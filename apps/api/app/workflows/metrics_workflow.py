"""DailyMetricsWorkflow: nightly repo analytics snapshot (Epic 8, Task 4).

Runs at 00:00 UTC via the "daily-repo-metrics" cron schedule:
fetch active repo ids -> calculate each repo's previous-UTC-day metrics
(sequential) -> one batch upsert into `repo_metrics`. Every active repo gets
exactly one row per run; re-runs are idempotent.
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
    ScheduleSpec,
    ScheduleUpdate,
)

with workflow.unsafe.imports_passed_through():
    from app.activities.metrics_activities import (
        calculate_repo_metrics_activity,
        fetch_active_repo_ids_activity,
        upsert_repo_metrics_activity,
    )
    from app.core.config import settings
    from app.core.schedule_config import schedule_cron

logger = logging.getLogger("devorbyx.workflows.metrics")

DAILY_METRICS_SCHEDULE_ID = "daily-repo-metrics"
_DAILY_METRICS_CRON = "0 0 * * *"
_INGESTION_QUEUE_FALLBACK = "devorbyx-ingestion-queue"


@workflow.defn(name="DailyMetricsWorkflow")
class DailyMetricsWorkflow:
    """Aggregates and upserts previous-UTC-day metrics for every active repo."""

    @workflow.run
    async def run(self, input: None = None) -> dict[str, Any]:
        repo_ids = await workflow.execute_activity(
            fetch_active_repo_ids_activity,
            start_to_close_timeout=timedelta(seconds=300),
        )

        rows = []
        for repo_id in repo_ids:
            row = await workflow.execute_activity(
                calculate_repo_metrics_activity,
                args=[repo_id],
                start_to_close_timeout=timedelta(seconds=300),
            )
            rows.append(row)

        if rows:
            await workflow.execute_activity(
                upsert_repo_metrics_activity,
                args=[rows],
                start_to_close_timeout=timedelta(seconds=300),
            )

        logger.info("Daily metrics run aggregated %d repo(s)", len(rows))
        return {"repos_aggregated": len(rows)}


def _daily_metrics_schedule(task_queue: str) -> Schedule:
    return Schedule(
        action=ScheduleActionStartWorkflow(
            DailyMetricsWorkflow.run,
            id=f"{DAILY_METRICS_SCHEDULE_ID}-workflow",
            task_queue=task_queue,
        ),
        spec=ScheduleSpec(
            cron_expressions=[schedule_cron("TEMPORAL_METRICS_CRON", _DAILY_METRICS_CRON)]
        ),
    )


async def ensure_daily_metrics_schedule(
    client: Client, task_queue: str | None = None
) -> ScheduleHandle:
    """Creates the daily metrics cron schedule, or updates it if already running.

    Idempotent: safe to call on every worker startup.
    """
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", _INGESTION_QUEUE_FALLBACK)
    schedule = _daily_metrics_schedule(tq)

    try:
        return await client.create_schedule(DAILY_METRICS_SCHEDULE_ID, schedule)
    except ScheduleAlreadyRunningError:
        handle = client.get_schedule_handle(DAILY_METRICS_SCHEDULE_ID)
        await handle.update(lambda inp: ScheduleUpdate(schedule=schedule))
        logger.info("Updated existing schedule '%s'", DAILY_METRICS_SCHEDULE_ID)
        return handle
