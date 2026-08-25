"""SecretScanWorkflow — push-triggered leaked-credential detection (Epic 23, Task 130).

Runs on every repository push event:
1. Fetch the raw commit diff via the GitHub API.
2. Scan added lines with the deterministic regex + Shannon-entropy scanner.
3. Persist new findings into `leaked_secrets` (hints only — zero retention).
4. Fire a critical in-app alert and dispatch `secret.leaked` org webhooks.
"""

import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.notifications import send_in_app_notification_activity
    from app.activities.secret_scan import (
        dispatch_secret_alert_activity,
        fetch_commit_diff_activity,
        persist_leaked_secrets_activity,
        scan_diff_activity,
    )

logger = logging.getLogger("devorbyx.workflows.secret_scanning")

_ACTIVITY_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=1),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=30),
    maximum_attempts=3,
)


@dataclass
class SecretScanWorkflowInput:
    repo_id: str
    org_id: str
    repo_full_name: str
    commit_sha: str
    installation_id: int | None = None


@workflow.defn(name="SecretScanWorkflow")
class SecretScanWorkflow:
    """Durable scan-and-alert pipeline for credentials pushed to a repository."""

    @workflow.run
    async def run(self, input_data: SecretScanWorkflowInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input_data, dict):
            input_data = SecretScanWorkflowInput(
                repo_id=input_data.get("repo_id", ""),
                org_id=input_data.get("org_id", ""),
                repo_full_name=input_data.get("repo_full_name", ""),
                commit_sha=input_data.get("commit_sha", ""),
                installation_id=input_data.get("installation_id"),
            )

        logger.info(
            "SecretScanWorkflow started for %s @ %s",
            input_data.repo_full_name,
            input_data.commit_sha[:12],
        )

        # Activity 1: Fetch the raw git diff for the commit.
        diff_result = await workflow.execute_activity(
            fetch_commit_diff_activity,
            args=[input_data.repo_full_name, input_data.commit_sha, input_data.installation_id],
            start_to_close_timeout=timedelta(seconds=60),
            retry_policy=_ACTIVITY_RETRY,
        )
        if diff_result.get("skipped"):
            return {"status": "skipped", "findings": 0}

        # Activity 2: Deterministic scan of all added/modified lines.
        findings = await workflow.execute_activity(
            scan_diff_activity,
            diff_result["diff"],
            start_to_close_timeout=timedelta(seconds=60),
            retry_policy=_ACTIVITY_RETRY,
        )
        if not findings:
            return {"status": "clean", "findings": 0}

        # Activity 3: Persist findings (truncated hints only).
        await workflow.execute_activity(
            persist_leaked_secrets_activity,
            {
                "org_id": input_data.org_id,
                "repo_id": input_data.repo_id,
                "repo_full_name": input_data.repo_full_name,
                "commit_sha": input_data.commit_sha,
                "findings": findings,
            },
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=_ACTIVITY_RETRY,
        )

        # Activity 4a: Critical in-app alert to the org owner.
        summary_lines = "\n".join(
            f"• {f['file_path']}:{f['line_number']} ({f['secret_type']})" for f in findings[:10]
        )
        await workflow.execute_activity(
            send_in_app_notification_activity,
            {
                "org_id": input_data.org_id,
                "type": "error",
                "title": f"Leaked secrets detected in {input_data.repo_full_name}",
                "message": (
                    f"{len(findings)} potential secret(s) found in commit "
                    f"{input_data.commit_sha[:12]}:\n{summary_lines}"
                ),
            },
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=_ACTIVITY_RETRY,
        )

        # Activity 4b: Dispatch secret.leaked org webhooks.
        await workflow.execute_activity(
            dispatch_secret_alert_activity,
            {
                "org_id": input_data.org_id,
                "repo_full_name": input_data.repo_full_name,
                "commit_sha": input_data.commit_sha,
                "count": len(findings),
                "findings": findings,
            },
            start_to_close_timeout=timedelta(seconds=60),
            retry_policy=_ACTIVITY_RETRY,
        )

        return {"status": "alerted", "findings": len(findings)}
