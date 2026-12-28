"""Tests for DailyMetricsWorkflow, cron schedule, and worker registration (Epic 8, Task 4)."""

import uuid
from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock

import pytest
from temporalio import activity
from temporalio.client import (
    ScheduleAlreadyRunningError,
    ScheduleUpdate,
)
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.metrics_activities import (
    calculate_repo_metrics_activity,
    fetch_active_repo_ids_activity,
    upsert_repo_metrics_activity,
)
from app.workers.ingestion_worker import (
    ALL_INGESTION_ACTIVITIES,
    ALL_INGESTION_WORKFLOWS,
    INGESTION_TASK_QUEUE,
)
from app.workflows.metrics_workflow import (
    DAILY_METRICS_SCHEDULE_ID,
    DailyMetricsWorkflow,
    ensure_daily_metrics_schedule,
)

METRIC_ROW_KEYS = {
    "repo_id",
    "date",
    "total_pr_reviews",
    "approved_prs",
    "ai_approval_rate",
    "total_guardrail_violations",
    "critical_violations",
}


def _metric_row(repo_id: str, pr_total: int = 0) -> dict:
    return {
        "repo_id": repo_id,
        "date": datetime(2026, 8, 23, tzinfo=UTC),
        "total_pr_reviews": pr_total,
        "approved_prs": 0 if pr_total == 0 else pr_total - 1,
        "ai_approval_rate": 0.0,
        "total_guardrail_violations": 0,
        "critical_violations": 0,
    }


@pytest.mark.asyncio
async def test_workflow_fetch_calculate_upsert_order_and_passthrough():
    """Runs fetch -> calculate per repo (sequential) -> one batch upsert with all rows."""
    repo_ids = [str(uuid.uuid4()), str(uuid.uuid4())]
    calls: list[tuple[str, object]] = []
    rows_out: list[list[dict]] = []

    @activity.defn(name="fetch_active_repo_ids_activity")
    async def mock_fetch() -> list[str]:
        calls.append(("fetch", None))
        return list(repo_ids)

    @activity.defn(name="calculate_repo_metrics_activity")
    async def mock_calculate(repo_id: str) -> dict:
        calls.append(("calculate", repo_id))
        return _metric_row(repo_id, pr_total=len(calls))

    @activity.defn(name="upsert_repo_metrics_activity")
    async def mock_upsert(rows: list[dict]) -> int:
        calls.append(("upsert", len(rows)))
        rows_out.append(rows)
        return len(rows)

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-metrics-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[DailyMetricsWorkflow],
            activities=[mock_fetch, mock_calculate, mock_upsert],
        ):
            handle = await env.client.start_workflow(
                DailyMetricsWorkflow.run,
                id=f"daily-metrics-test-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result == {"repos_aggregated": 2}

    # Exact orchestration order: fetch once, then calculate per repo, then upsert last.
    assert [c[0] for c in calls] == ["fetch", "calculate", "calculate", "upsert"]
    assert [c[1] for c in calls[1:3]] == repo_ids

    # Rows from calculate passed through to upsert untouched.
    assert len(rows_out) == 1
    assert [r["repo_id"] for r in rows_out[0]] == repo_ids


@pytest.mark.asyncio
async def test_workflow_includes_zero_activity_repos():
    """Zero-activity repos still produce a row in the batch upsert."""

    @activity.defn(name="fetch_active_repo_ids_activity")
    async def mock_fetch() -> list[str]:
        return [str(uuid.uuid4())]

    @activity.defn(name="calculate_repo_metrics_activity")
    async def mock_calculate(repo_id: str) -> dict:
        return _metric_row(repo_id, pr_total=0)

    @activity.defn(name="upsert_repo_metrics_activity")
    async def mock_upsert(rows: list[dict]) -> int:
        captured_rows = rows
        return len(captured_rows)

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-metrics-zero-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[DailyMetricsWorkflow],
            activities=[mock_fetch, mock_calculate, mock_upsert],
        ):
            handle = await env.client.start_workflow(
                DailyMetricsWorkflow.run,
                id=f"daily-metrics-zero-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result == {"repos_aggregated": 1}


def test_ensure_schedule_creates_with_expected_spec():
    """Creates schedule 'daily-repo-metrics' with cron '0 0 * * *' on ingestion queue."""
    client = MagicMock()
    client.create_schedule = AsyncMock(return_value=MagicMock())

    handle = _run(ensure_daily_metrics_schedule(client))

    assert handle is client.create_schedule.return_value
    client.create_schedule.assert_awaited_once()
    sched_id = client.create_schedule.await_args.args[0]
    schedule = client.create_schedule.await_args.args[1]

    assert sched_id == "daily-repo-metrics"
    assert DAILY_METRICS_SCHEDULE_ID == "daily-repo-metrics"
    assert schedule.spec.cron_expressions == ["0 0 * * *"]

    action = schedule.action
    assert action.task_queue == INGESTION_TASK_QUEUE
    assert action.workflow == "DailyMetricsWorkflow"


def test_ensure_schedule_updates_when_already_running():
    """Existing running schedule id is updated instead of raising."""
    client = MagicMock()
    client.create_schedule = AsyncMock(side_effect=ScheduleAlreadyRunningError())
    handle = MagicMock()
    handle.update = AsyncMock()
    client.get_schedule_handle.return_value = handle

    returned = _run(ensure_daily_metrics_schedule(client))

    assert returned is handle
    client.create_schedule.assert_awaited_once()
    client.get_schedule_handle.assert_called_once_with("daily-repo-metrics")
    handle.update.assert_awaited_once()

    updater = handle.update.await_args.args[0]
    update = updater(MagicMock())
    assert isinstance(update, ScheduleUpdate)
    assert update.schedule.spec.cron_expressions == ["0 0 * * *"]


@pytest.mark.asyncio
async def test_run_ingestion_worker_survives_schedule_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Downed schedule service logs a warning but never blocks worker startup."""
    import app.workers.ingestion_worker as iw

    client = MagicMock()
    client.create_schedule = AsyncMock()
    monkeypatch.setattr(iw.Client, "connect", AsyncMock(return_value=client))
    monkeypatch.setattr(iw, "start_health_server", MagicMock())
    monkeypatch.setattr(
        iw, "ensure_daily_metrics_schedule", AsyncMock(side_effect=RuntimeError("no svc"))
    )
    fake_worker = MagicMock()
    fake_worker.run = AsyncMock()
    monkeypatch.setattr(iw, "create_ingestion_worker", lambda *a, **k: fake_worker)

    awaited = []

    async def fake_run() -> None:
        awaited.append(True)

    fake_worker.run.side_effect = fake_run
    await iw.run_ingestion_worker(temporal_address="localhost:7233")

    assert awaited == [True]


def test_metrics_registered_on_ingestion_worker():
    """Workflow + all three metrics activities are registered for the ingestion worker."""
    assert DailyMetricsWorkflow in ALL_INGESTION_WORKFLOWS
    assert fetch_active_repo_ids_activity in ALL_INGESTION_ACTIVITIES
    assert calculate_repo_metrics_activity in ALL_INGESTION_ACTIVITIES
    assert upsert_repo_metrics_activity in ALL_INGESTION_ACTIVITIES


def _run(coro):
    import asyncio

    return asyncio.new_event_loop().run_until_complete(coro)
