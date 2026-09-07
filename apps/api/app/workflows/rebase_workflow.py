"""RebaseWorkflow — auto-rebase one AI branch after the base branch moved (Task 183).

Dispatched from the push webhook handler (via the web app) once per active AI
branch. Staggers the GitHub API call by `stagger_index` steps so a push to the
default branch with many open AI PRs does not trip secondary rate limits.

Single activity: update_branch_activity (merge-only, never rewrites history).
"""

import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.rebase import mark_conflict_handoff, update_branch_activity

logger = logging.getLogger("devorbyx.workflows.rebase")

_ACTIVITY_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=1),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=30),
    maximum_attempts=3,
)

_STAGGER_STEP = timedelta(seconds=1.5)
_MAX_STAGGER = timedelta(seconds=15)


@dataclass
class RebaseWorkflowInput:
    run_id: str
    repo_id: str
    org_id: str
    repo_full_name: str
    branch_name: str
    pr_number: int
    base_sha: str
    installation_id: int | None = None
    stagger_index: int = 0


@workflow.defn(name="RebaseWorkflow")
class RebaseWorkflow:
    """Brings one AI branch up to date with the moved base branch."""

    @workflow.run
    async def run(self, input_data: RebaseWorkflowInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input_data, dict):
            try:
                pr_number = int(input_data.get("pr_number") or 0)
            except (TypeError, ValueError):
                pr_number = 0
            try:
                stagger_index = int(input_data.get("stagger_index") or 0)
            except (TypeError, ValueError):
                stagger_index = 0
            installation_id = input_data.get("installation_id")
            try:
                installation_id = int(installation_id) if installation_id is not None else None
            except (TypeError, ValueError):
                installation_id = None
            input_data = RebaseWorkflowInput(
                run_id=str(input_data.get("run_id") or ""),
                repo_id=str(input_data.get("repo_id") or ""),
                org_id=str(input_data.get("org_id") or ""),
                repo_full_name=str(input_data.get("repo_full_name") or ""),
                branch_name=str(input_data.get("branch_name") or ""),
                pr_number=pr_number,
                base_sha=str(input_data.get("base_sha") or ""),
                installation_id=installation_id,
                stagger_index=max(stagger_index, 0),
            )

        logger.info(
            "RebaseWorkflow started for run %s branch %s (PR #%d)",
            input_data.run_id,
            input_data.branch_name,
            input_data.pr_number,
        )

        if input_data.stagger_index > 0:
            await workflow.sleep(min(input_data.stagger_index * _STAGGER_STEP, _MAX_STAGGER))

        result = await workflow.execute_activity(
            update_branch_activity,
            {
                "repo_full_name": input_data.repo_full_name,
                "branch_name": input_data.branch_name,
                "pr_number": input_data.pr_number,
                "installation_id": input_data.installation_id,
            },
            start_to_close_timeout=timedelta(seconds=90),
            retry_policy=_ACTIVITY_RETRY,
        )
        if result.get("status") == "conflict":
            try:
                http_status = int(result.get("http_status") or 0)
            except (TypeError, ValueError):
                http_status = 0
            handoff = await workflow.execute_activity(
                mark_conflict_handoff,
                {
                    "run_id": input_data.run_id,
                    "org_id": input_data.org_id,
                    "repo_id": input_data.repo_id,
                    "repo_full_name": input_data.repo_full_name,
                    "branch_name": input_data.branch_name,
                    "pr_number": input_data.pr_number,
                    "installation_id": input_data.installation_id,
                    "http_status": http_status,
                },
                start_to_close_timeout=timedelta(seconds=60),
                retry_policy=_ACTIVITY_RETRY,
            )
            handoff["run_id"] = input_data.run_id
            return handoff
        result["run_id"] = input_data.run_id
        return result
