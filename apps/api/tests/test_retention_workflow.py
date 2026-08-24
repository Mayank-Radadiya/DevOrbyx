"""Tests for DataRetentionWorkflow and its nightly cron schedule (Task 105)."""

import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest
from temporalio import activity
from temporalio.client import (
    ScheduleAlreadyRunningError,
    ScheduleOverlapPolicy,
    WorkflowFailureError,
)
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.workflows.retention_workflow import (
    RETENTION_CRON,
    SCHEDULE_ID,
    DataRetentionWorkflow,
    ensure_retention_schedule,
)


def _mock_retention_activities(track: list[str]):
    @activity.defn(name="prune_old_logs_activity")
    async def _prune(payload: dict | None = None) -> dict:
        track.append("logs")
        return {"status": "success", "deleted": {"audit_logs": 10}, "cutoff": "cutoff"}

    @activity.defn(name="delete_expired_tokens_activity")
    async def _tokens(payload: dict | None = None) -> dict:
        track.append("tokens")
        return {"status": "success", "deleted": {"personal_access_tokens": 3}}

    @activity.defn(name="hard_delete_expired_accounts_activity")
    async def _accounts(payload: dict | None = None) -> dict:
        track.append("accounts")
        return {"status": "success", "users_deleted": 1, "orgs_deleted": 0}

    return [_prune, _tokens, _accounts]


@pytest.mark.asyncio
async def test_data_retention_workflow_runs_all_activities_in_order():
    track: list[str] = []
    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-retention-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[DataRetentionWorkflow],
            activities=_mock_retention_activities(track),
        ):
            handle = await env.client.start_workflow(
                DataRetentionWorkflow.run,
                id=f"data-retention-test-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "success"
    assert track == ["logs", "tokens", "accounts"]
    assert result["logs"]["deleted"]["audit_logs"] == 10
    assert result["tokens"]["deleted"]["personal_access_tokens"] == 3
    assert result["accounts"]["users_deleted"] == 1
    assert result["accounts"]["orgs_deleted"] == 0


@pytest.mark.asyncio
async def test_data_retention_workflow_surfaces_activity_failure():
    @activity.defn(name="prune_old_logs_activity")
    async def _boom(payload: dict | None = None) -> dict:
        raise RuntimeError("db down")

    @activity.defn(name="delete_expired_tokens_activity")
    async def _unused_tokens(payload: dict | None = None) -> dict:
        return {}

    @activity.defn(name="hard_delete_expired_accounts_activity")
    async def _unused_accounts(payload: dict | None = None) -> dict:
        return {}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-retention-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[DataRetentionWorkflow],
            activities=[_boom, _unused_tokens, _unused_accounts],
        ):
            handle = await env.client.start_workflow(
                DataRetentionWorkflow.run,
                id=f"data-retention-fail-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            with pytest.raises(WorkflowFailureError):
                await handle.result()


def _schedule_client(already_running: bool):
    client = MagicMock()
    if already_running:
        client.create_schedule = AsyncMock(side_effect=ScheduleAlreadyRunningError())
        handle = MagicMock()
        handle.update = AsyncMock()
        client.get_schedule_handle.return_value = handle
    else:
        client.create_schedule = AsyncMock()
        client.get_schedule_handle = MagicMock(side_effect=AssertionError("not expected"))
    return client


@pytest.mark.asyncio
async def test_ensure_retention_schedule_creates_daily_cron():
    client = _schedule_client(already_running=False)

    await ensure_retention_schedule(client, task_queue="tq-x")

    client.create_schedule.assert_awaited_once()
    args = client.create_schedule.await_args.args
    assert args[0] == SCHEDULE_ID
    schedule = args[1]
    assert schedule.spec.cron_expressions == [RETENTION_CRON]
    assert schedule.policy.overlap == ScheduleOverlapPolicy.SKIP
    action = schedule.action
    assert action.task_queue == "tq-x"


@pytest.mark.asyncio
async def test_ensure_retention_schedule_updates_when_already_running():
    client = _schedule_client(already_running=True)

    await ensure_retention_schedule(client, task_queue="tq-x")

    client.get_schedule_handle.assert_called_once_with(SCHEDULE_ID)
    handle = client.get_schedule_handle.return_value
    handle.update.assert_awaited_once()
