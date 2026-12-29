"""Temporal Workflow for automated data retention and GDPR purges (Task 105).

Runs nightly on a Temporal Schedule (cron `0 3 * * *`) to:
1. Prune telemetry logs older than the retention window (batched).
2. Delete expired personal access tokens.
3. Hard-delete users/orgs whose 30-day soft-delete grace window has elapsed.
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
)
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.retention_activities import (
        delete_expired_tokens_activity,
        hard_delete_expired_accounts_activity,
        prune_old_logs_activity,
        purge_org_data_activity,
        purge_user_data_activity,
    )
    from app.core.config import settings
    from app.core.schedule_config import schedule_cron

logger = logging.getLogger("devorbyx.workflows.retention")

_INGESTION_QUEUE_FALLBACK = "devorbyx-ingestion-queue"

SCHEDULE_ID = "data-retention-daily"
RETENTION_CRON = "0 3 * * *"  # nightly at 03:00 UTC

_SKIP_OVERLAP = SchedulePolicy(overlap=ScheduleOverlapPolicy.SKIP)

_RETRY_POLICY = RetryPolicy(
    initial_interval=timedelta(seconds=2),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=30),
    maximum_attempts=3,
)


@workflow.defn(name="DataRetentionWorkflow")
class DataRetentionWorkflow:
    """Orchestrates nightly log pruning, token cleanup, and GDPR hard deletes."""

    @workflow.run
    async def run(self, input: dict[str, Any] | None = None) -> dict[str, Any]:
        input = input or {}
        logger.info("Starting DataRetentionWorkflow (payload keys: %s)", sorted(input))

        logs = await workflow.execute_activity(
            prune_old_logs_activity,
            input.get("logs"),
            start_to_close_timeout=timedelta(minutes=30),
            retry_policy=_RETRY_POLICY,
        )
        tokens = await workflow.execute_activity(
            delete_expired_tokens_activity,
            input.get("tokens"),
            start_to_close_timeout=timedelta(minutes=10),
            retry_policy=_RETRY_POLICY,
        )
        accounts = await workflow.execute_activity(
            hard_delete_expired_accounts_activity,
            input.get("accounts"),
            start_to_close_timeout=timedelta(hours=1),
            retry_policy=_RETRY_POLICY,
        )

        return {"status": "success", "logs": logs, "tokens": tokens, "accounts": accounts}


_PURGE_RETRY_POLICY = RetryPolicy(
    initial_interval=timedelta(seconds=5),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(minutes=5),
    maximum_attempts=10,  # Vault blips retry; activity raises until Vault confirms destroy
)


@workflow.defn(name="OrgPurgeWorkflow")
class OrgPurgeWorkflow:
    """Hard-purges one org (user-triggered). Must finish within 24h of trigger."""

    @workflow.run
    async def run(self, input: dict[str, Any]) -> dict[str, Any]:
        return await workflow.execute_activity(
            purge_org_data_activity,
            input,
            start_to_close_timeout=timedelta(hours=12),
            retry_policy=_PURGE_RETRY_POLICY,
        )


@workflow.defn(name="UserPurgeWorkflow")
class UserPurgeWorkflow:
    """Hard-purges one user account (user-triggered). 24h SLA."""

    @workflow.run
    async def run(self, input: dict[str, Any]) -> dict[str, Any]:
        return await workflow.execute_activity(
            purge_user_data_activity,
            input,
            start_to_close_timeout=timedelta(hours=12),
            retry_policy=_PURGE_RETRY_POLICY,
        )


def _retention_schedule(task_queue: str) -> Schedule:
    return Schedule(
        action=ScheduleActionStartWorkflow(
            DataRetentionWorkflow.run,
            id=f"{SCHEDULE_ID}-workflow",
            task_queue=task_queue,
        ),
        spec=ScheduleSpec(
            cron_expressions=[schedule_cron("TEMPORAL_DATA_RETENTION_CRON", RETENTION_CRON)]
        ),
        policy=_SKIP_OVERLAP,
    )


async def ensure_retention_schedule(
    client: Client, task_queue: str | None = None
) -> ScheduleHandle:
    """Creates the nightly retention cron schedule, or updates it if already running.

    Idempotent: safe to call on every worker startup.
    """
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", _INGESTION_QUEUE_FALLBACK)
    schedule = _retention_schedule(tq)

    try:
        return await client.create_schedule(SCHEDULE_ID, schedule)
    except ScheduleAlreadyRunningError:
        handle = client.get_schedule_handle(SCHEDULE_ID)
        await handle.update(lambda inp: ScheduleUpdate(schedule=schedule))
        logger.info("Updated existing schedule '%s'", SCHEDULE_ID)
        return handle


# Re-export repo disconnect cleanup workflow (Task 146)
from app.workflows.retention_workflows import (  # noqa: E402
    RepoDisconnectCleanupWorkflow,
    start_repo_disconnect_cleanup_workflow,
)

__all__ = [
    "DataRetentionWorkflow",
    "RepoDisconnectCleanupWorkflow",
    "ensure_retention_schedule",
    "start_repo_disconnect_cleanup_workflow",
]
