"""Unit and integration tests for Sentry Temporal Interceptor & Worker error tracking (Task 121)."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.worker import ExecuteActivityInput

from app.core.config import settings
from app.core.sentry import (
    SentryActivityInboundInterceptor,
    SentryInterceptor,
    init_sentry,
)
from app.workers.ingestion_worker import create_ingestion_worker


def test_init_sentry_disabled_when_dsn_unset(monkeypatch):
    """SDK safely no-ops and returns False if SENTRY_DSN is missing."""
    monkeypatch.setattr(settings, "SENTRY_DSN", None)
    monkeypatch.setattr(settings, "NEXT_PUBLIC_SENTRY_DSN", None)

    with patch("sentry_sdk.init") as mock_init:
        result = init_sentry()
        assert result is False
        mock_init.assert_not_called()


def test_init_sentry_enabled_when_dsn_present(monkeypatch):
    """SDK initializes with correct environment and PII before_send scrubber."""
    test_dsn = "https://public@sentry.example.com/12345"
    monkeypatch.setattr(settings, "SENTRY_DSN", test_dsn)
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(settings, "SENTRY_TRACES_SAMPLE_RATE", 0.5)

    with patch("sentry_sdk.init") as mock_init:
        result = init_sentry()
        assert result is True
        mock_init.assert_called_once()
        kwargs = mock_init.call_args.kwargs
        assert kwargs["dsn"] == test_dsn
        assert kwargs["environment"] == "production"
        assert kwargs["traces_sample_rate"] == 0.5
        assert kwargs["send_default_pii"] is False
        assert callable(kwargs["before_send"])


@pytest.mark.asyncio
async def test_sentry_activity_inbound_interceptor_success():
    """Successful activities execute normally through the interceptor."""
    mock_next = AsyncMock()
    mock_next.execute_activity = AsyncMock(return_value="activity_output")

    interceptor = SentryActivityInboundInterceptor(mock_next)

    input_data = ExecuteActivityInput(
        fn=lambda: None,
        args=[],
        executor=None,
        headers={},
    )

    result = await interceptor.execute_activity(input_data)
    assert result == "activity_output"
    mock_next.execute_activity.assert_called_once_with(input_data)


@pytest.mark.asyncio
async def test_sentry_activity_inbound_interceptor_captures_exception(monkeypatch):
    """Failing activities trigger Sentry exception capture with Temporal metadata tags
    and re-raise the exception.
    """
    failing_exc = RuntimeError("Database connection timed out during ingestion")

    mock_next = AsyncMock()
    mock_next.execute_activity = AsyncMock(side_effect=failing_exc)

    interceptor = SentryActivityInboundInterceptor(mock_next)

    input_data = ExecuteActivityInput(
        fn=lambda: None,
        args=[],
        executor=None,
        headers={},
    )

    mock_info = MagicMock()
    mock_info.activity_type = "clone_repo_activity"
    mock_info.activity_id = "act-123"
    mock_info.workflow_id = "wf-repo-456"
    mock_info.workflow_type = "RepoIngestionWorkflow"
    mock_info.task_queue = "devorbyx-ingestion-queue"
    mock_info.attempt = 2

    with (
        patch("sentry_sdk.is_initialized", return_value=True),
        patch("sentry_sdk.capture_exception") as mock_capture,
        patch("temporalio.activity.in_activity", return_value=True),
        patch("temporalio.activity.info", return_value=mock_info),
    ):
        with pytest.raises(RuntimeError) as exc_info:
            await interceptor.execute_activity(input_data)

        assert "Database connection timed out" in str(exc_info.value)
        mock_capture.assert_called_once_with(failing_exc)


@pytest.mark.asyncio
async def test_sentry_activity_tagged_with_active_run_id():
    """Exact requirement test: Throwing a deliberate exception in a Python Temporal activity
    logs the error to the tracking service, tagged with the active run_id.
    """
    deliberate_exc = RuntimeError("Simulated Temporal activity failure in agent execution loop")
    active_run_id = "01956789-abcd-7000-8000-123456789abc"
    triggered_user_id = "usr_agent_tester_123"

    mock_next = AsyncMock()
    mock_next.execute_activity = AsyncMock(side_effect=deliberate_exc)

    interceptor = SentryActivityInboundInterceptor(mock_next)

    # Activity executed with run_id and user_id in input payload
    input_data = ExecuteActivityInput(
        fn=lambda: None,
        args=[{"run_id": active_run_id, "triggered_by_user_id": triggered_user_id}],
        executor=None,
        headers={},
    )

    mock_info = MagicMock()
    mock_info.activity_type = "execute_agent_loop_activity"
    mock_info.activity_id = "act-run-loop-001"
    mock_info.workflow_id = f"run-{active_run_id}"
    mock_info.workflow_type = "RunWorkflow"
    mock_info.task_queue = "devorbyx-ingestion-queue"
    mock_info.attempt = 1

    mock_scope = MagicMock()

    with (
        patch("sentry_sdk.is_initialized", return_value=True),
        patch("sentry_sdk.isolation_scope") as mock_isolation_scope,
        patch("sentry_sdk.capture_exception") as mock_capture,
        patch("temporalio.activity.in_activity", return_value=True),
        patch("temporalio.activity.info", return_value=mock_info),
    ):
        mock_isolation_scope.return_value.__enter__.return_value = mock_scope

        with pytest.raises(RuntimeError) as exc_info:
            await interceptor.execute_activity(input_data)

        assert "Simulated Temporal activity failure" in str(exc_info.value)
        mock_capture.assert_called_once_with(deliberate_exc)

        # Assert active run_id and user_id are tagged on the tracking scope
        mock_scope.set_tag.assert_any_call("run_id", active_run_id)
        mock_scope.set_tag.assert_any_call("user_id", triggered_user_id)
        mock_scope.set_tag.assert_any_call("temporal.activity_type", "execute_agent_loop_activity")
        mock_scope.set_tag.assert_any_call("temporal.workflow_id", f"run-{active_run_id}")
        mock_scope.set_user.assert_called_once_with({"id": triggered_user_id})


def test_create_ingestion_worker_includes_sentry_interceptor():
    """Worker creation registers SentryInterceptor in its interceptor pipeline."""
    mock_client = MagicMock()

    with patch("app.workers.ingestion_worker.Worker") as mock_worker_cls:
        create_ingestion_worker(mock_client, task_queue="test-queue")

        mock_worker_cls.assert_called_once()
        kwargs = mock_worker_cls.call_args.kwargs
        assert kwargs["task_queue"] == "test-queue"
        interceptors = kwargs.get("interceptors", [])
        assert any(isinstance(i, SentryInterceptor) for i in interceptors)
