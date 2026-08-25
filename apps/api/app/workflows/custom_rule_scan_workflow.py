"""CustomRuleScanWorkflow — Deterministic Regex-based Policy Scanning (Epic 23, Task 132).

Evaluates pushed code diffs against organization-defined custom rules with ReDoS timeouts,
and logs detected violations into `guardrail_logs` with source='custom_rule'.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.custom_rules import (
        fetch_active_custom_rules_activity,
        persist_custom_rule_violations_activity,
        scan_diff_for_custom_rules_activity,
    )
    from app.activities.secret_scan import fetch_commit_diff_activity

logger = logging.getLogger("devorbyx.workflows.custom_rule_scanning")

_ACTIVITY_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=1),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=30),
    maximum_attempts=3,
)


@dataclass
class CustomRuleScanWorkflowInput:
    repo_id: str
    org_id: str
    repo_full_name: str
    commit_sha: str
    pull_request_number: int | None = None
    installation_id: int | None = None


@workflow.defn(name="CustomRuleScanWorkflow")
class CustomRuleScanWorkflow:
    """Evaluates custom regex rules against commit diffs."""

    @workflow.run
    async def run(self, input_data: CustomRuleScanWorkflowInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input_data, dict):
            input_data = CustomRuleScanWorkflowInput(
                repo_id=input_data.get("repo_id", ""),
                org_id=input_data.get("org_id", ""),
                repo_full_name=input_data.get("repo_full_name", ""),
                commit_sha=input_data.get("commit_sha", ""),
                pull_request_number=input_data.get("pull_request_number"),
                installation_id=input_data.get("installation_id"),
            )

        logger.info(
            "CustomRuleScanWorkflow started for %s @ %s",
            input_data.repo_full_name,
            input_data.commit_sha[:12],
        )

        # 1. Fetch active custom rules for this org
        rules: list[dict[str, Any]] = await workflow.execute_activity(
            fetch_active_custom_rules_activity,
            args=[input_data.org_id],
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=_ACTIVITY_RETRY,
        )

        if not rules:
            logger.info(
                "No active custom rules configured for org %s; skipping scan",
                input_data.org_id,
            )
            return {"status": "clean", "findings": 0}

        # 2. Fetch raw commit diff
        diff_result = await workflow.execute_activity(
            fetch_commit_diff_activity,
            args=[input_data.repo_full_name, input_data.commit_sha, input_data.installation_id],
            start_to_close_timeout=timedelta(seconds=60),
            retry_policy=_ACTIVITY_RETRY,
        )

        if diff_result.get("skipped") or not diff_result.get("diff"):
            return {"status": "skipped", "findings": 0}

        # 3. Scan diff against custom rules
        findings: list[dict[str, Any]] = await workflow.execute_activity(
            scan_diff_for_custom_rules_activity,
            args=[diff_result["diff"], rules],
            start_to_close_timeout=timedelta(seconds=60),
            retry_policy=_ACTIVITY_RETRY,
        )

        if not findings:
            return {"status": "clean", "findings": 0}

        # 4. Persist findings to guardrail_logs with source='custom_rule'
        await workflow.execute_activity(
            persist_custom_rule_violations_activity,
            args=[
                {
                    "org_id": input_data.org_id,
                    "repo_id": input_data.repo_id,
                    "pull_request_number": input_data.pull_request_number,
                    "findings": findings,
                }
            ],
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=_ACTIVITY_RETRY,
        )

        return {"status": "violations_logged", "findings": len(findings)}
