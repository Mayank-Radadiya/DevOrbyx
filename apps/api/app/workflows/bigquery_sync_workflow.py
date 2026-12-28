"""Temporal Workflow for Automated BigQuery Data Warehousing Pipeline (Task 189).

Scheduled hourly (0 * * * *) to:
1. extract_bigquery_deltas_activity  — extracts delta runs, audit logs, and token events
   from PostgreSQL since last sync.
2. transform_bigquery_deltas_activity — normalizes and cleans data (stringifies JSON fields,
   normalizes types, adds synced_at).
3. load_bigquery_tables_activity     — loads partitioned batches into BigQuery tables
   (runs_analytics, token_burn_metrics, organization_activity) with ignore_unknown_values=True.
"""

from __future__ import annotations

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
    from app.activities.bigquery_activities import (
        extract_bigquery_deltas_activity,
        load_bigquery_tables_activity,
        transform_bigquery_deltas_activity,
    )
    from app.core.config import settings
    from app.core.schedule_config import schedule_cron

logger = logging.getLogger("devorbyx.workflows.bigquery_sync")

BIGQUERY_SYNC_SCHEDULE_ID = "bigquery-sync-hourly"
BIGQUERY_SYNC_CRON = "0 * * * *"  # Incremental hourly cron
_INGESTION_QUEUE_FALLBACK = "devorbyx-ingestion-queue"

_SKIP_OVERLAP = SchedulePolicy(overlap=ScheduleOverlapPolicy.SKIP)

_BIGQUERY_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=5),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(minutes=5),
    maximum_attempts=5,
)


@workflow.defn(name="BigQuerySyncWorkflow")
class BigQuerySyncWorkflow:
    """Incrementally extracts PostgreSQL telemetry and loads into BigQuery partitioned tables."""

    @workflow.run
    async def run(self, input: dict[str, Any] | None = None) -> dict[str, Any]:
        input = input or {}
        last_sync_timestamp = input.get("last_sync_timestamp")
        lookback_minutes = int(input.get("lookback_minutes", 65))
        dataset_id = input.get("dataset_id") or getattr(
            settings, "BIGQUERY_DATASET_ID", "devorbyx_analytics"
        )
        project_id = input.get("project_id") or getattr(settings, "BIGQUERY_PROJECT_ID", None)

        logger.info(
            "Starting BigQuerySyncWorkflow (last_sync=%s, lookback_minutes=%d, dataset=%s)",
            last_sync_timestamp,
            lookback_minutes,
            dataset_id,
        )

        extracted = await workflow.execute_activity(
            extract_bigquery_deltas_activity,
            {
                "last_sync_timestamp": last_sync_timestamp,
                "lookback_minutes": lookback_minutes,
            },
            start_to_close_timeout=timedelta(minutes=15),
            retry_policy=_BIGQUERY_RETRY,
        )

        transformed = await workflow.execute_activity(
            transform_bigquery_deltas_activity,
            extracted,
            start_to_close_timeout=timedelta(minutes=15),
            retry_policy=_BIGQUERY_RETRY,
        )

        load_result = await workflow.execute_activity(
            load_bigquery_tables_activity,
            {
                "dataset_id": dataset_id,
                "project_id": project_id,
                "runs": transformed.get("runs", []),
                "token_burn_metrics": transformed.get("token_burn_metrics", []),
                "organization_activity": transformed.get("organization_activity", []),
            },
            start_to_close_timeout=timedelta(minutes=30),
            retry_policy=_BIGQUERY_RETRY,
        )

        return {
            "status": "success",
            "synced_at": transformed.get("synced_at"),
            "runs_count": len(transformed.get("runs", [])),
            "token_metrics_count": len(transformed.get("token_burn_metrics", [])),
            "organization_activity_count": len(transformed.get("organization_activity", [])),
            "load_results": load_result,
        }


def _sync_schedule(task_queue: str) -> Schedule:
    return Schedule(
        action=ScheduleActionStartWorkflow(
            BigQuerySyncWorkflow.run,
            id=f"{BIGQUERY_SYNC_SCHEDULE_ID}-workflow",
            task_queue=task_queue,
        ),
        spec=ScheduleSpec(
            cron_expressions=[schedule_cron("TEMPORAL_BIGQUERY_EXPORT_CRON", BIGQUERY_SYNC_CRON)]
        ),
        policy=_SKIP_OVERLAP,
    )


async def ensure_bigquery_sync_schedule(
    client: Client, task_queue: str | None = None
) -> ScheduleHandle:
    """Creates the hourly BigQuery sync cron schedule, or updates it if running."""
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", _INGESTION_QUEUE_FALLBACK)
    schedule = _sync_schedule(tq)

    try:
        return await client.create_schedule(BIGQUERY_SYNC_SCHEDULE_ID, schedule)
    except ScheduleAlreadyRunningError:
        handle = client.get_schedule_handle(BIGQUERY_SYNC_SCHEDULE_ID)
        await handle.update(lambda inp: ScheduleUpdate(schedule=schedule))
        logger.info("Updated existing schedule '%s'", BIGQUERY_SYNC_SCHEDULE_ID)
        return handle


async def start_bigquery_sync_workflow(
    client: Client,
    task_queue: str | None = None,
    workflow_id: str | None = None,
    input_data: dict[str, Any] | None = None,
) -> WorkflowHandle:
    """Manual trigger helper for BigQuerySyncWorkflow (ops / testing / backfill)."""
    wid = workflow_id or f"bigquery-sync-manual-{workflow.uuid.uuid4()}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", _INGESTION_QUEUE_FALLBACK)
    return await client.start_workflow(
        BigQuerySyncWorkflow.run,
        input_data or {},
        id=wid,
        task_queue=tq,
        execution_timeout=timedelta(hours=2),
        id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
    )


__all__ = [
    "BIGQUERY_SYNC_CRON",
    "BIGQUERY_SYNC_SCHEDULE_ID",
    "BigQuerySyncWorkflow",
    "ensure_bigquery_sync_schedule",
    "start_bigquery_sync_workflow",
]
