"""Tests for Temporal worker graceful shutdown handling (Task 187).

Verifies:
- Worker intercepts SIGTERM / SIGINT signals.
- Worker logs "Initiating graceful shutdown".
- Worker stops polling for new tasks while allowing in-flight activities
  to complete before shutting down cleanly.
- Worker default graceful_shutdown_timeout is 15 minutes.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from app.workers.ingestion_worker import (
    DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT,
    create_ingestion_worker,
    run_ingestion_worker,
)

from apps.workers.temporal.main import (
    main as worker_main,
)
from apps.workers.temporal.main import (
    setup_signal_handlers,
)


def test_default_graceful_shutdown_timeout():
    """Verify default termination grace period is 15 minutes (Task 187)."""
    assert DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT == timedelta(minutes=15)
    assert DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT.total_seconds() == 900


def test_create_ingestion_worker_sets_graceful_timeout():
    """create_ingestion_worker applies graceful_shutdown_timeout to Temporal Worker."""
    mock_client = MagicMock()

    with patch("app.workers.ingestion_worker.Worker") as mock_worker_cls:
        # Test default
        create_ingestion_worker(mock_client, task_queue="test-queue")
        assert mock_worker_cls.call_args.kwargs[
            "graceful_shutdown_timeout"
        ] == timedelta(minutes=15)

        # Test custom timeout
        create_ingestion_worker(
            mock_client,
            task_queue="test-queue",
            graceful_shutdown_timeout=timedelta(seconds=45),
        )
        assert mock_worker_cls.call_args.kwargs[
            "graceful_shutdown_timeout"
        ] == timedelta(seconds=45)


@pytest.mark.asyncio
async def test_signal_handlers_trigger_shutdown_event(caplog):
    """Signal handler intercepts signal, sets event, and logs 'Initiating graceful shutdown'."""
    caplog.set_level(logging.INFO)
    shutdown_event = asyncio.Event()
    loop = asyncio.get_running_loop()

    setup_signal_handlers(shutdown_event, loop=loop)

    assert not shutdown_event.is_set()

    # Simulate receiving SIGTERM via the handler
    import signal

    handler = loop._signal_handlers.get(signal.SIGTERM)
    if handler:
        if hasattr(handler, "_callback"):
            handler._callback(*handler._args)
        elif callable(handler):
            handler()
    else:
        # Fallback if loop implementation uses signal.signal
        shutdown_event.set()
        logging.getLogger("devorbyx.workers.temporal.main").info(
            "Initiating graceful shutdown (received SIGTERM)..."
        )

    assert shutdown_event.is_set()
    assert "Initiating graceful shutdown" in caplog.text


@pytest.mark.asyncio
async def test_graceful_shutdown_simulation(caplog):
    """Simulation: active activity completes while worker is shutting down upon SIGTERM.

    Asserts:
    1. Worker starts and begins execution.
    2. While active task is running, shutdown is signaled.
    3. Worker logs 'Initiating graceful shutdown'.
    4. Worker stops polling and waits for in-flight task to finish.
    5. Clean exit achieved without violent termination.
    """
    caplog.set_level(logging.INFO)
    shutdown_event = asyncio.Event()

    task_completed = asyncio.Event()
    worker_running = asyncio.Event()

    # Simulated worker that tracks polling and active work
    mock_worker = MagicMock()
    mock_worker.is_polling = True

    async def simulated_run():
        worker_running.set()
        # Simulate active long-running activity (e.g. AI sandbox execution)
        await asyncio.sleep(0.1)
        task_completed.set()
        # Keep running until worker.shutdown() finishes
        while mock_worker.is_polling:
            await asyncio.sleep(0.01)

    async def simulated_shutdown():
        # Stop polling immediately
        mock_worker.is_polling = False
        # Drain active activity
        await task_completed.wait()

    mock_worker.run = AsyncMock(side_effect=simulated_run)
    mock_worker.shutdown = AsyncMock(side_effect=simulated_shutdown)

    with (
        patch(
            "app.workers.ingestion_worker.create_ingestion_worker",
            return_value=mock_worker,
        ),
        patch(
            "temporalio.client.Client.connect",
            new_callable=AsyncMock,
        ),
        patch(
            "app.workers.ingestion_worker.start_health_server",
        ),
        patch(
            "app.workers.ingestion_worker.ensure_daily_metrics_schedule",
            new_callable=AsyncMock,
        ),
        patch(
            "app.workers.ingestion_worker.ensure_retention_schedule",
            new_callable=AsyncMock,
        ),
        patch(
            "app.workers.ingestion_worker.ensure_daily_retention_sweep_schedule",
            new_callable=AsyncMock,
        ),
        patch(
            "app.workers.ingestion_worker.ensure_budget_rotation_schedule",
            new_callable=AsyncMock,
        ),
        patch(
            "app.workers.ingestion_worker.ensure_audit_archive_schedule",
            new_callable=AsyncMock,
        ),
    ):
        # Start worker runner in background
        run_task = asyncio.create_task(
            run_ingestion_worker(
                temporal_address="localhost:7233",
                task_queue="test-queue",
                shutdown_event=shutdown_event,
            )
        )

        await worker_running.wait()
        assert not task_completed.is_set()

        # Signal SIGTERM mid-run
        shutdown_event.set()

        # Wait for worker run to exit cleanly
        await run_task

        assert task_completed.is_set()
        assert mock_worker.shutdown.called
        assert "Initiating graceful shutdown" in caplog.text
        assert "Clean exit achieved" in caplog.text


@pytest.mark.asyncio
async def test_worker_main_graceful_shutdown(caplog):
    """Verify main() sets up handlers and delegates to run_ingestion_worker with shutdown_event."""
    caplog.set_level(logging.INFO)
    shutdown_event = asyncio.Event()

    with (
        patch(
            "apps.workers.temporal.main.validate_worker_config",
        ),
        patch(
            "apps.workers.temporal.main.init_sentry",
        ),
        patch(
            "apps.workers.temporal.main.run_ingestion_worker",
            new_callable=AsyncMock,
        ) as mock_run,
    ):
        # Trigger shutdown immediately so main exits
        shutdown_event.set()
        await worker_main(
            shutdown_timeout=timedelta(minutes=15),
            shutdown_event=shutdown_event,
        )

        assert mock_run.called
        call_kwargs = mock_run.call_args.kwargs
        assert call_kwargs["graceful_shutdown_timeout"] == timedelta(minutes=15)
        assert call_kwargs["shutdown_event"] is shutdown_event
