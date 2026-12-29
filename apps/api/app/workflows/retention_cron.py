"""Temporal Workflow for automated daily retention sweep (cron) (Task 148).

Scheduled background workflow that acts as the ultimate safety net for the
Ephemeral Brain policy. Runs daily to audit the system, explicitly verifying
that any repositories disconnected or accounts deleted more than 24 hours ago
have been completely purged of all data.

If violations are detected:
1. Raises a high-severity CRITICAL alert (logged to Sentry/Datadog and platform admins).
2. Automatically enqueues remediation purges:
   - purge_org_data_activity for orphaned org data
   - purge_repo_data_activity for orphaned repo data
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
    from app.activities.audit_activities import (
        audit_orphaned_data_activity,
        emit_retention_alert_activity,
    )
    from app.activities.retention_activities import (
        purge_org_data_activity,
        purge_repo_data_activity,
    )
    from app.core.config import settings
    from app.core.schedule_config import schedule_cron

logger = logging.getLogger("devorbyx.workflows.retention_cron")

_INGESTION_QUEUE_FALLBACK = "devorbyx-ingestion-queue"

RETENTION_SWEEP_SCHEDULE_ID = "daily-retention-sweep"
RETENTION_SWEEP_CRON = "0 0 * * *"  # Midnight UTC daily

_SKIP_OVERLAP = SchedulePolicy(overlap=ScheduleOverlapPolicy.SKIP)

_ACTIVITY_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=2),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=30),
    maximum_attempts=3,
)

_PURGE_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=5),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(minutes=5),
    maximum_attempts=5,
)


@workflow.defn(name="DailyRetentionSweepWorkflow")
class DailyRetentionSweepWorkflow:
    """Orchestrates scheduled audit and auto-remediation for retention SLA violations."""

    @workflow.run
    async def run(self, input: dict[str, Any] | None = None) -> dict[str, Any]:
        payload: dict[str, Any] = input or {}
        logger.info("Starting DailyRetentionSweepWorkflow (payload: %s)", sorted(payload.keys()))

        # 1. Read-Only Audit
        audit_result = await workflow.execute_activity(
            audit_orphaned_data_activity,
            payload,
            start_to_close_timeout=timedelta(minutes=30),
            retry_policy=_ACTIVITY_RETRY,
        )

        orphaned_repo_ids = audit_result.get("orphaned_repo_ids", [])
        orphaned_org_ids = audit_result.get("orphaned_org_ids", [])
        violations_found = bool(
            audit_result.get("violations_found") or orphaned_repo_ids or orphaned_org_ids
        )

        alert_result: dict[str, Any] | None = None
        org_purge_results: list[dict[str, Any]] = []
        repo_purge_results: list[dict[str, Any]] = []

        if violations_found:
            # 2. Alerting: High-severity alert with un-purged IDs
            logger.critical(
                "CRITICAL [Retention SLA Violation]: Ephemeral Brain SLA violated! "
                "Found %d orphaned repo(s): %s; %d orphaned org(s): %s",
                len(orphaned_repo_ids),
                orphaned_repo_ids,
                len(orphaned_org_ids),
                orphaned_org_ids,
            )

            alert_result = await workflow.execute_activity(
                emit_retention_alert_activity,
                {
                    "orphaned_repo_ids": orphaned_repo_ids,
                    "orphaned_org_ids": orphaned_org_ids,
                    "details": audit_result,
                },
                start_to_close_timeout=timedelta(minutes=5),
                retry_policy=_ACTIVITY_RETRY,
            )

            # 3. Remediation: Enqueue appropriate purge activities
            # A) Remediate orphaned orgs first
            for org_id in orphaned_org_ids:
                try:
                    res = await workflow.execute_activity(
                        purge_org_data_activity,
                        {"org_id": org_id},
                        start_to_close_timeout=timedelta(hours=2),
                        retry_policy=_PURGE_RETRY,
                    )
                    org_purge_results.append(res)
                except Exception as org_err:
                    logger.error("Failed remediation purge for org %s: %s", org_id, org_err)
                    raise

            # B) Remediate orphaned repos
            for repo_id in orphaned_repo_ids:
                try:
                    res = await workflow.execute_activity(
                        purge_repo_data_activity,
                        {"repo_id": repo_id, "base_dir": payload.get("base_dir")},
                        start_to_close_timeout=timedelta(minutes=30),
                        retry_policy=_PURGE_RETRY,
                    )
                    repo_purge_results.append(res)
                except Exception as repo_err:
                    logger.error("Failed remediation purge for repo %s: %s", repo_id, repo_err)
                    raise

        logger.info(
            "DailyRetentionSweepWorkflow finished. Violations detected: %s, "
            "Repos purged: %d, Orgs purged: %d",
            violations_found,
            len(repo_purge_results),
            len(org_purge_results),
        )

        return {
            "status": "success",
            "violations_detected": violations_found,
            "audit": audit_result,
            "alert_emitted": alert_result is not None,
            "alert": alert_result,
            "remediation": {
                "org_purges": org_purge_results,
                "repo_purges": repo_purge_results,
            },
        }


def _retention_sweep_schedule(task_queue: str) -> Schedule:
    return Schedule(
        action=ScheduleActionStartWorkflow(
            DailyRetentionSweepWorkflow.run,
            id=f"{RETENTION_SWEEP_SCHEDULE_ID}-workflow",
            task_queue=task_queue,
        ),
        spec=ScheduleSpec(
            cron_expressions=[schedule_cron("TEMPORAL_RETENTION_SWEEP_CRON", RETENTION_SWEEP_CRON)]
        ),
        policy=_SKIP_OVERLAP,
    )


async def ensure_daily_retention_sweep_schedule(
    client: Client, task_queue: str | None = None
) -> ScheduleHandle:
    """Creates the daily retention sweep cron schedule, or updates it if already running.

    Idempotent: safe to call on every worker startup.
    """
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", _INGESTION_QUEUE_FALLBACK)
    schedule = _retention_sweep_schedule(tq)

    try:
        return await client.create_schedule(RETENTION_SWEEP_SCHEDULE_ID, schedule)
    except ScheduleAlreadyRunningError:
        handle = client.get_schedule_handle(RETENTION_SWEEP_SCHEDULE_ID)
        await handle.update(lambda inp: ScheduleUpdate(schedule=schedule))
        logger.info("Updated existing retention sweep schedule '%s'", RETENTION_SWEEP_SCHEDULE_ID)
        return handle


async def start_daily_retention_sweep_workflow(
    client: Client,
    task_queue: str | None = None,
    workflow_id: str | None = None,
    input_data: dict[str, Any] | None = None,
) -> WorkflowHandle:
    """Manual trigger helper for DailyRetentionSweepWorkflow."""
    manual_tag = str(workflow.uuid.uuid4()) if hasattr(workflow, "uuid") else "run"
    wid = workflow_id or f"retention-sweep-manual-{manual_tag}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", _INGESTION_QUEUE_FALLBACK)

    return await client.start_workflow(
        DailyRetentionSweepWorkflow.run,
        input_data or {},
        id=wid,
        task_queue=tq,
        execution_timeout=timedelta(hours=24),
        id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
    )


__all__ = [
    "DailyRetentionSweepWorkflow",
    "RETENTION_SWEEP_CRON",
    "RETENTION_SWEEP_SCHEDULE_ID",
    "ensure_daily_retention_sweep_schedule",
    "start_daily_retention_sweep_workflow",
]
