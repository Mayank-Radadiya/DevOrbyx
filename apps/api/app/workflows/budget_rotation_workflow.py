"""Temporal Workflow for budget period rotation (Task 110).

Runs daily on a Temporal Schedule (cron `15 0 * * *`) and resets
`budget_caps.current_spend` for monthly caps whose billing window elapsed.
"""

import logging
from datetime import timedelta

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
)
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.budget_activities import rotate_budget_periods_activity
    from app.core.config import settings
    from app.core.schedule_config import schedule_cron

logger = logging.getLogger("devorbyx.workflows.budget_rotation")

_INGESTION_QUEUE_FALLBACK = "devorbyx-ingestion-queue"

SCHEDULE_ID = "budget-period-rotation"
ROTATION_CRON = "15 0 * * *"  # daily at 00:15 UTC

_SKIP_OVERLAP = SchedulePolicy(overlap=ScheduleOverlapPolicy.SKIP)

_RETRY_POLICY = RetryPolicy(
    initial_interval=timedelta(seconds=2),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=30),
    maximum_attempts=3,
)


@workflow.defn(name="BudgetRotationWorkflow")
class BudgetRotationWorkflow:
    """Rotates monthly budget caps whose period has elapsed."""

    @workflow.run
    async def run(self, input: dict | None = None) -> dict:
        result = await workflow.execute_activity(
            rotate_budget_periods_activity,
            input or {},
            start_to_close_timeout=timedelta(minutes=5),
            retry_policy=_RETRY_POLICY,
        )
        return result


def _rotation_schedule(task_queue: str) -> Schedule:
    return Schedule(
        action=ScheduleActionStartWorkflow(
            BudgetRotationWorkflow.run,
            id=f"{SCHEDULE_ID}-workflow",
            task_queue=task_queue,
        ),
        spec=ScheduleSpec(
            cron_expressions=[schedule_cron("TEMPORAL_BUDGET_ROTATION_CRON", ROTATION_CRON)]
        ),
        policy=_SKIP_OVERLAP,
    )


async def ensure_budget_rotation_schedule(
    client: Client, task_queue: str | None = None
) -> ScheduleHandle:
    """Creates the daily rotation cron schedule, or updates it if already running.

    Idempotent: safe to call on every worker startup.
    """
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", _INGESTION_QUEUE_FALLBACK)
    schedule = _rotation_schedule(tq)

    try:
        return await client.create_schedule(SCHEDULE_ID, schedule)
    except ScheduleAlreadyRunningError:
        handle = client.get_schedule_handle(SCHEDULE_ID)
        await handle.update(lambda inp: ScheduleUpdate(schedule=schedule))
        logger.info("Updated existing schedule '%s'", SCHEDULE_ID)
        return handle
