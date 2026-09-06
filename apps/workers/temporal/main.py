"""Temporal Worker main entrypoint and schedule registration (Task 148)."""

import asyncio
import logging
import sys
from pathlib import Path

# Ensure apps/api is on the python search path when executed directly
_API_DIR = str(Path(__file__).resolve().parents[2] / "api")
if _API_DIR not in sys.path:
    sys.path.insert(0, _API_DIR)

from app.core.sentry import (
    SentryActivityInboundInterceptor,
    SentryInterceptor,
    init_sentry,
)
from app.workers.ingestion_worker import (
    ALL_INGESTION_ACTIVITIES,
    ALL_INGESTION_WORKFLOWS,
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


async def main() -> None:
    """Runs the Temporal worker with all ingestion, retention, and cron workflows."""
    # Fail-fast boot guard: crash immediately if production env is misconfigured
    validate_worker_config()
    init_sentry()
    logger.info(
        "Starting DevOrbit Temporal Worker from apps/workers/temporal/main.py..."
    )
    await run_ingestion_worker()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(main())


__all__ = [
    "ALL_INGESTION_ACTIVITIES",
    "ALL_INGESTION_WORKFLOWS",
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
]
