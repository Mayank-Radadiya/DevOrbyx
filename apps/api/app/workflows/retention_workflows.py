"""Temporal Workflow for repository disconnect data purging and retention (Task 146).

Orchestrates:
1. Graceful cancellation of in-flight AI runs (Task 84) to avoid pulling context mid-execution.
2. Hard deletion of embeddings and code embeddings for the repository.
3. Removal of shallow cloned repository directories from worker disks.
4. Marking the repository as inactive (repos.is_active = false).
Guarantees execution within a 24-hour PRD SLA by executing immediately upon disconnect.
"""

import logging
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import Client, WorkflowHandle
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.retention_activities import (
        cancel_in_flight_runs_activity,
        purge_repo_data_activity,
    )
    from app.core.config import settings

logger = logging.getLogger("devorbyx.workflows.retention_workflows")

_INGESTION_QUEUE_FALLBACK = "devorbyx-ingestion-queue"

_ACTIVITY_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=2),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=60),
    maximum_attempts=5,
)


@workflow.defn(name="RepoDisconnectCleanupWorkflow")
class RepoDisconnectCleanupWorkflow:
    """Orchestrates immediate repository data purging upon disconnect."""

    @workflow.run
    async def run(self, input: str | dict[str, Any]) -> dict[str, Any]:
        payload: dict[str, Any] = input if isinstance(input, dict) else {"repo_id": str(input)}
        raw_repo_id = payload.get("repo_id", "")
        repo_id = str(raw_repo_id).strip()

        logger.info("Starting RepoDisconnectCleanupWorkflow for repo %s", repo_id)

        # 1. Edge Case: Cancel any in-flight runs for this repository
        in_flight_result: dict[str, Any] = {}
        try:
            in_flight_result = await workflow.execute_activity(
                cancel_in_flight_runs_activity,
                {"repo_id": repo_id},
                start_to_close_timeout=timedelta(minutes=5),
                retry_policy=_ACTIVITY_RETRY,
            )

            # For each returned workflow ID, request external workflow cancellation
            workflow_ids = in_flight_result.get("workflow_ids", [])
            for wid in workflow_ids:
                if wid:
                    try:
                        ext_handle = workflow.get_external_workflow_handle(wid)
                        await ext_handle.cancel()
                        logger.info("Signalled cancellation to in-flight workflow %s", wid)
                    except Exception as cancel_exc:
                        logger.warning(
                            "Could not cancel external workflow handle for %s: %s",
                            wid,
                            cancel_exc,
                        )
        except Exception as run_cancel_err:
            logger.warning(
                "In-flight run cancellation encountered an error; proceeding with purge: %s",
                run_cancel_err,
            )

        # 2. Database & File System Purge: Hard delete embeddings, remove clones, mark inactive
        purge_result = await workflow.execute_activity(
            purge_repo_data_activity,
            payload,
            start_to_close_timeout=timedelta(minutes=30),
            retry_policy=_ACTIVITY_RETRY,
        )

        logger.info(
            "RepoDisconnectCleanupWorkflow completed successfully for repo %s",
            repo_id,
        )

        return {
            "status": "success",
            "repo_id": repo_id,
            "cancelled_runs": in_flight_result.get("cancelled_runs", 0),
            "run_ids": in_flight_result.get("run_ids", []),
            "purge_result": purge_result,
        }


async def start_repo_disconnect_cleanup_workflow(
    client: Client,
    repo_id: str,
    clone_path: str | None = None,
    task_queue: str | None = None,
    workflow_id: str | None = None,
) -> WorkflowHandle:
    """Helper to start RepoDisconnectCleanupWorkflow with collision-safe workflow ID."""
    wid = workflow_id or f"repo-disconnect-cleanup-{repo_id}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", _INGESTION_QUEUE_FALLBACK)
    payload = {"repo_id": repo_id}
    if clone_path:
        payload["clone_path"] = clone_path

    return await client.start_workflow(
        RepoDisconnectCleanupWorkflow.run,
        payload,
        id=wid,
        task_queue=tq,
        execution_timeout=timedelta(hours=24),
        id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
    )
