"""Temporal Workflow for SOC 2 audit-log archival (Task 184).

Scheduled daily at midnight (00:00 UTC) to:
1. extract_archivable_batches_activity — finds partitions of audit_logs and
   compliance_logs older than the 90-day retention window.
2. upload_archive_batch_activity        — gzips each partition to JSON Lines
   and PUTs it to the immutable S3 bucket (Object Lock / WORM), verifying the
   ETag before reporting success.
3. purge_archived_batches_activity      — deletes the archived rows from
   Postgres. Only uploads the S3 PUT explicitly confirmed are deleted.

Data-integrity contract: a failed/uncertain upload raises UploadFailedError,
which aborts the workflow before any SQL DELETE executes; Temporal retries and
the logs remain safely in Postgres for the next run.
"""

import logging
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import (
    Client,
    Schedule,
    ScheduleActionStartWorkflow,
    ScheduleAlreadyRunningError,
    ScheduleHandle,
    ScheduleOverlapPolicy,
    SchedulePolicy,
    ScheduleSpec,
    ScheduleUpdate,
    WorkflowHandle,
)
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.storage_activities import (
        extract_archivable_batches_activity,
        purge_archived_batches_activity,
        upload_archive_batch_activity,
    )
    from app.core.config import settings
    from app.core.schedule_config import schedule_cron

logger = logging.getLogger("devorbyx.workflows.log_retention")

_INGESTION_QUEUE_FALLBACK = "devorbyx-ingestion-queue"

AUDIT_ARCHIVE_SCHEDULE_ID = "audit-log-archive-daily"
AUDIT_ARCHIVE_CRON = "0 0 * * *"  # Midnight UTC daily

_SKIP_OVERLAP = SchedulePolicy(overlap=ScheduleOverlapPolicy.SKIP)

_ARCHIVE_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=5),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(minutes=5),
    maximum_attempts=5,
)


@workflow.defn(name="LogRetentionWorkflow")
class LogRetentionWorkflow:
    """Archives >90-day audit/compliance logs to immutable S3, then purges Postgres."""

    @workflow.run
    async def run(self, input: dict[str, Any] | None = None) -> dict[str, Any]:
        input = input or {}
        retention_days = int(
            input.get(
                "retention_days",
                getattr(settings, "AUDIT_ARCHIVE_RETENTION_DAYS", 90),
            )
        )
        logger.info("Starting LogRetentionWorkflow (retention_days=%d)", retention_days)

        batches = await workflow.execute_activity(
            extract_archivable_batches_activity,
            {"retention_days": retention_days},
            start_to_close_timeout=timedelta(minutes=30),
            retry_policy=_ARCHIVE_RETRY,
        )

        if not batches:
            logger.info("No archivable batches today; exiting cleanly")
            return {"status": "success", "empty_batch": True, "archived_files": 0}

        uploads: list[dict[str, Any]] = []
        for batch in batches:
            res = await workflow.execute_activity(
                upload_archive_batch_activity,
                {
                    "source": batch["source"],
                    "org_id": batch["org_id"],
                    "year": batch["year"],
                    "month": batch["month"],
                    "retention_days": retention_days,
                },
                start_to_close_timeout=timedelta(minutes=30),
                retry_policy=_ARCHIVE_RETRY,
            )
            uploads.append(res)

        # Distinct org_id in the s3 key is `org_<id>`; system compliance rows use
        # prefix `compliance-logs/system`. Verify each upload reported success.
        confirmed = [u for u in uploads if u.get("uploaded") and u.get("etag")]

        purge_result: dict[str, Any] = {"status": "skipped", "deleted": {}}
        if confirmed:
            purge_result = await workflow.execute_activity(
                purge_archived_batches_activity,
                {"uploads": confirmed},
                start_to_close_timeout=timedelta(minutes=30),
                retry_policy=_ARCHIVE_RETRY,
            )
        else:
            logger.warning("No uploads confirmed; skipping purge to avoid data loss")

        return {
            "status": "success",
            "empty_batch": False,
            "batches": batches,
            "uploads": uploads,
            "archived_files": len(confirmed),
            "purge": purge_result,
        }


def _archive_schedule(task_queue: str) -> Schedule:
    return Schedule(
        action=ScheduleActionStartWorkflow(
            LogRetentionWorkflow.run,
            id=f"{AUDIT_ARCHIVE_SCHEDULE_ID}-workflow",
            task_queue=task_queue,
        ),
        spec=ScheduleSpec(
            cron_expressions=[schedule_cron("TEMPORAL_AUDIT_ARCHIVE_CRON", AUDIT_ARCHIVE_CRON)]
        ),
        policy=_SKIP_OVERLAP,
    )


async def ensure_audit_archive_schedule(
    client: Client, task_queue: str | None = None
) -> ScheduleHandle:
    """Creates the daily audit-log archive cron schedule, or updates it if running.

    Idempotent: safe to call on every worker startup.
    """
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", _INGESTION_QUEUE_FALLBACK)
    schedule = _archive_schedule(tq)

    try:
        return await client.create_schedule(AUDIT_ARCHIVE_SCHEDULE_ID, schedule)
    except ScheduleAlreadyRunningError:
        handle = client.get_schedule_handle(AUDIT_ARCHIVE_SCHEDULE_ID)
        await handle.update(lambda inp: ScheduleUpdate(schedule=schedule))
        logger.info("Updated existing schedule '%s'", AUDIT_ARCHIVE_SCHEDULE_ID)
        return handle


async def start_audit_archive_workflow(
    client: Client,
    task_queue: str | None = None,
    workflow_id: str | None = None,
    input_data: dict[str, Any] | None = None,
) -> WorkflowHandle:
    """Manual trigger helper for LogRetentionWorkflow (ops / tests)."""
    wid = workflow_id or f"audit-log-archive-manual-{workflow.uuid.uuid4()}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", _INGESTION_QUEUE_FALLBACK)
    return await client.start_workflow(
        LogRetentionWorkflow.run,
        input_data or {},
        id=wid,
        task_queue=tq,
        execution_timeout=timedelta(hours=24),
        id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
    )


__all__ = [
    "AUDIT_ARCHIVE_CRON",
    "AUDIT_ARCHIVE_SCHEDULE_ID",
    "LogRetentionWorkflow",
    "ensure_audit_archive_schedule",
    "start_audit_archive_workflow",
]
