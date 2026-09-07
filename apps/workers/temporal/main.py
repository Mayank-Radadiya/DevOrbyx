"""Temporal Worker main entrypoint and schedule registration (Task 148 & 187)."""

from __future__ import annotations

import asyncio
import logging
import signal
import sys
from datetime import timedelta
from pathlib import Path

# Ensure apps/api and repo root are on the python search path when executed directly
_REPO_ROOT = str(Path(__file__).resolve().parents[3])
_API_DIR = str(Path(__file__).resolve().parents[2] / "api")
for _p in (_REPO_ROOT, _API_DIR):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from app.core.sentry import (
    SentryActivityInboundInterceptor,
    SentryInterceptor,
    init_sentry,
)
from app.workers.ingestion_worker import (
    ALL_INGESTION_ACTIVITIES,
    ALL_INGESTION_WORKFLOWS,
    DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT,
    create_ingestion_worker,
    run_ingestion_worker,
)
from app.workflows.retention_cron import (
    RETENTION_SWEEP_CRON,
    RETENTION_SWEEP_SCHEDULE_ID,
    DailyRetentionSweepWorkflow,
    ensure_daily_retention_sweep_schedule,
)

from apps.workers.temporal.config import validate_worker_config

logger = logging.getLogger("devorbyx.workers.temporal.main")


def setup_signal_handlers(
    shutdown_event: asyncio.Event,
    loop: asyncio.AbstractEventLoop | None = None,
) -> None:
    """Configures SIGTERM and SIGINT interceptors to trigger graceful shutdown.

    When SIGTERM is received (e.g. during rolling deployments or container stops),
    the worker stops polling for new tasks, allows active sandboxes to complete
    within the grace period (15m default), and exits cleanly.
    """
    target_loop = loop or asyncio.get_running_loop()

    def _handle_signal(sig_name: str) -> None:
        logger.info("Initiating graceful shutdown (received %s)...", sig_name)
        if not shutdown_event.is_set():
            shutdown_event.set()

    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            target_loop.add_signal_handler(sig, lambda s=sig.name: _handle_signal(s))
        except (NotImplementedError, AttributeError, ValueError):
            # Fallback for environments where add_signal_handler is not available
            signal.signal(
                sig,
                lambda signum, frame, s=sig.name: target_loop.call_soon_threadsafe(
                    _handle_signal, s
                ),
            )


async def main(
    shutdown_timeout: timedelta = DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT,
    shutdown_event: asyncio.Event | None = None,
) -> None:
    """Runs the Temporal worker with all ingestion, retention, and cron workflows."""
    # Fail-fast boot guard: crash immediately if production env is misconfigured
    validate_worker_config()
    init_sentry()
    logger.info(
        "Starting DevOrbit Temporal Worker from apps/workers/temporal/main.py..."
    )

    event = shutdown_event if shutdown_event is not None else asyncio.Event()
    setup_signal_handlers(event)

    await run_ingestion_worker(
        graceful_shutdown_timeout=shutdown_timeout,
        shutdown_event=event,
    )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(main())


__all__ = [
    "ALL_INGESTION_ACTIVITIES",
    "ALL_INGESTION_WORKFLOWS",
    "DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT",
    "RETENTION_SWEEP_CRON",
    "RETENTION_SWEEP_SCHEDULE_ID",
    "DailyRetentionSweepWorkflow",
    "SentryActivityInboundInterceptor",
    "SentryInterceptor",
    "create_ingestion_worker",
    "ensure_daily_retention_sweep_schedule",
    "init_sentry",
    "main",
    "run_ingestion_worker",
    "setup_signal_handlers",
]
