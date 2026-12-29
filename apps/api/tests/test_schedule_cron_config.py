from collections.abc import Awaitable, Callable
from unittest.mock import AsyncMock

import pytest
from temporalio.client import Client, ScheduleHandle

from app.workflows.bigquery_sync_workflow import ensure_bigquery_sync_schedule
from app.workflows.budget_rotation_workflow import ensure_budget_rotation_schedule
from app.workflows.log_retention_workflow import ensure_audit_archive_schedule
from app.workflows.metrics_workflow import ensure_daily_metrics_schedule
from app.workflows.retention_cron import ensure_daily_retention_sweep_schedule
from app.workflows.retention_workflow import ensure_retention_schedule

ScheduleRegistration = Callable[..., Awaitable[ScheduleHandle]]
SCHEDULES = [
    (ensure_daily_metrics_schedule, "TEMPORAL_METRICS_CRON", "0 0 * * *"),
    (ensure_daily_retention_sweep_schedule, "TEMPORAL_RETENTION_SWEEP_CRON", "0 0 * * *"),
    (ensure_audit_archive_schedule, "TEMPORAL_AUDIT_ARCHIVE_CRON", "0 0 * * *"),
    (ensure_retention_schedule, "TEMPORAL_DATA_RETENTION_CRON", "0 3 * * *"),
    (ensure_budget_rotation_schedule, "TEMPORAL_BUDGET_ROTATION_CRON", "15 0 * * *"),
    (ensure_bigquery_sync_schedule, "TEMPORAL_BIGQUERY_EXPORT_CRON", "0 * * * *"),
]


@pytest.mark.parametrize("ensure, env_key, default", SCHEDULES)
@pytest.mark.parametrize("override", [None, "  5,15 6-18/2 * * 1-5  "])
@pytest.mark.asyncio
async def test_schedule_uses_default_or_explicit_override(
    monkeypatch: pytest.MonkeyPatch,
    ensure: ScheduleRegistration,
    env_key: str,
    default: str,
    override: str | None,
) -> None:
    if override is None:
        monkeypatch.delenv(env_key, raising=False)
    else:
        monkeypatch.setenv(env_key, override)
    client = AsyncMock(spec=Client)

    await ensure(client, task_queue="configured-queue")

    client.create_schedule.assert_awaited_once()
    _, schedule = client.create_schedule.await_args.args
    assert schedule.spec.cron_expressions == [default if override is None else override.strip()]
    assert schedule.action.task_queue == "configured-queue"


@pytest.mark.parametrize("ensure, env_key, _default", SCHEDULES)
@pytest.mark.parametrize("override", ["", "invalid cron", "60 0 * * *", "0 */0 * * *"])
@pytest.mark.asyncio
async def test_bad_schedule_is_rejected_before_registration(
    monkeypatch: pytest.MonkeyPatch,
    ensure: ScheduleRegistration,
    env_key: str,
    _default: str,
    override: str,
) -> None:
    monkeypatch.setenv(env_key, override)
    client = AsyncMock(spec=Client)

    with pytest.raises(ValueError, match=env_key):
        await ensure(client, task_queue="configured-queue")

    client.create_schedule.assert_not_awaited()
