"""DocsRefreshWorkflow — push-triggered documentation drift refresh (Epic 26, Task 190).

Runs on default-branch pushes that plausibly drifted project docs:
1. Fetch the raw commit diff via the GitHub API (reused secret-scan activity).
2. Synthesize a single-file doc patch (deterministic pre-check + LLM rewrite).
3. Commit the patch to `devorbit/docs-{shortsha}` (never the default branch).
4. Open a docs PR for human review.

No-drift pushes exit cleanly with `no_drift` and create no PR.
"""

import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.docs_refresh import (
        commit_docs_patch_activity,
        create_docs_pr_activity,
        synthesize_docs_patch_activity,
    )
    from app.activities.secret_scan import fetch_commit_diff_activity

logger = logging.getLogger("devorbyx.workflows.docs_refresh")

_ACTIVITY_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=1),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=30),
    maximum_attempts=3,
)


@dataclass
class DocsRefreshWorkflowInput:
    repo_id: str
    org_id: str
    repo_full_name: str
    commit_sha: str
    branch: str = "main"
    installation_id: int | None = None
    affected_files: list[str] | None = None


@workflow.defn(name="DocsRefreshWorkflow")
class DocsRefreshWorkflow:
    """Refreshes project documentation after a drift-candidate push."""

    @workflow.run
    async def run(self, input_data: DocsRefreshWorkflowInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input_data, dict):
            installation_id = input_data.get("installation_id")
            try:
                installation_id = int(installation_id) if installation_id is not None else None
            except (TypeError, ValueError):
                installation_id = None
            affected = input_data.get("affected_files") or []
            input_data = DocsRefreshWorkflowInput(
                repo_id=str(input_data.get("repo_id") or ""),
                org_id=str(input_data.get("org_id") or ""),
                repo_full_name=str(input_data.get("repo_full_name") or ""),
                commit_sha=str(input_data.get("commit_sha") or ""),
                branch=str(input_data.get("branch") or "main"),
                installation_id=installation_id,
                affected_files=[str(f) for f in affected],
            )

        logger.info(
            "DocsRefreshWorkflow started for %s @ %s",
            input_data.repo_full_name,
            input_data.commit_sha[:12],
        )

        # Activity 1: Fetch the raw git diff for the commit.
        diff_result = await workflow.execute_activity(
            fetch_commit_diff_activity,
            args=[
                input_data.repo_full_name,
                input_data.commit_sha,
                input_data.installation_id,
            ],
            start_to_close_timeout=timedelta(seconds=60),
            retry_policy=_ACTIVITY_RETRY,
        )
        if diff_result.get("skipped"):
            return {"status": "skipped"}

        # Activity 2: Synthesize the doc patch (no_drift exits cleanly, no PR).
        patch = await workflow.execute_activity(
            synthesize_docs_patch_activity,
            {
                "repo_full_name": input_data.repo_full_name,
                "commit_sha": input_data.commit_sha,
                "branch": input_data.branch,
                "installation_id": input_data.installation_id,
                "org_id": input_data.org_id,
                "diff": diff_result["diff"],
                "affected_files": input_data.affected_files or [],
            },
            start_to_close_timeout=timedelta(seconds=180),
            retry_policy=_ACTIVITY_RETRY,
        )
        if patch.get("status") == "no_drift":
            return {"status": "no_drift", "reason": patch.get("reason", "")}

        # Activity 3: Commit the patch to a docs branch (never the base).
        committed = await workflow.execute_activity(
            commit_docs_patch_activity,
            {
                "repo_full_name": input_data.repo_full_name,
                "base_branch": input_data.branch,
                "target_file": patch["target_file"],
                "updated_content": patch["updated_content"],
                "commit_sha": input_data.commit_sha,
                "installation_id": input_data.installation_id,
            },
            start_to_close_timeout=timedelta(seconds=120),
            retry_policy=_ACTIVITY_RETRY,
        )

        # Activity 4: Open the docs PR for human review.
        pr = await workflow.execute_activity(
            create_docs_pr_activity,
            {
                "repo_full_name": input_data.repo_full_name,
                "docs_branch": committed["docs_branch"],
                "base_branch": input_data.branch,
                "target_file": patch["target_file"],
                "summary": patch.get("summary", ""),
                "commit_sha": input_data.commit_sha,
                "installation_id": input_data.installation_id,
            },
            start_to_close_timeout=timedelta(seconds=60),
            retry_policy=_ACTIVITY_RETRY,
        )

        return {
            "status": "pr_created",
            "pr_url": pr["pr_url"],
            "pr_number": pr["pr_number"],
            "target_file": patch["target_file"],
            "docs_branch": committed["docs_branch"],
        }
