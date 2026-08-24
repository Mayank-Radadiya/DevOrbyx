"""Temporal Activities for data retention / GDPR hard purges (Task 105).

Batched deletes so long-running purges stay resumable and heartbeat-friendly:
log pruning drains allowlisted tables in bounded batches, expired tokens are
swept in one statement, and soft-deleted accounts past their grace window are
hard-deleted by id chunks (FK ON DELETE CASCADE removes children).
"""

import asyncio
import logging
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from typing import Any

from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.database import get_db_pool

logger = logging.getLogger("devorbyx.activities.retention")

TABLES_AND_COLUMNS: dict[str, str] = {
    "audit_logs": "created_at",
    "ai_actions": "created_at",
    "guardrail_logs": "created_at",
}  # allowlist — table/column names interpolated only from these constants

BATCH_SIZE = 5000
BATCH_SLEEP_SECONDS = 0.25


async def _batched_delete(
    pool: Any, table: str, column: str, cutoff: datetime, batch_size: int
) -> int:
    """Deletes rows older than `cutoff` in `batch_size` chunks; returns total deleted."""
    total = 0
    while True:
        try:
            async with pool.acquire() as conn:
                status = await conn.execute(
                    f"DELETE FROM {table} WHERE {column} < $1 "
                    f"AND id IN (SELECT id FROM {table} WHERE {column} < $1 LIMIT $2)",
                    cutoff,
                    batch_size,
                )
        except Exception as db_err:
            logger.error("Batched delete failed on %s: %s", table, db_err)
            raise ApplicationError(f"Batched delete failed on {table}: {db_err}") from db_err
        deleted = int(status.split()[-1])
        total += deleted
        activity.heartbeat()
        if deleted == 0:
            return total
        await asyncio.sleep(BATCH_SLEEP_SECONDS)


@activity.defn(name="prune_old_logs_activity")
async def prune_old_logs_activity(payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """Prunes allowlisted log tables older than `retention_days` in batches.

    Args:
        payload: Optional dict with `retention_days` (default 90) and
            `batch_size` (default 5000).

    Returns:
        Dict with status, per-table deleted row counts, and ISO cutoff.
    """
    payload = payload or {}
    retention_days = int(payload.get("retention_days", 90))
    batch_size = int(payload.get("batch_size", BATCH_SIZE))
    cutoff = datetime.now(UTC) - timedelta(days=retention_days)

    pool = await get_db_pool()
    deleted: dict[str, int] = {}
    for table, column in TABLES_AND_COLUMNS.items():
        deleted[table] = await _batched_delete(pool, table, column, cutoff, batch_size)

    logger.info(
        "Pruned logs older than %s: %s rows deleted across %d table(s)",
        cutoff.isoformat(),
        sum(deleted.values()),
        len(deleted),
    )
    return {"status": "success", "deleted": deleted, "cutoff": cutoff.isoformat()}


@activity.defn(name="delete_expired_tokens_activity")
async def delete_expired_tokens_activity(payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """Sweeps personal access tokens whose expires_at has passed."""
    cutoff = datetime.now(UTC)
    pool = await get_db_pool()
    try:
        async with pool.acquire() as conn:
            status = await conn.execute(
                "DELETE FROM personal_access_tokens WHERE expires_at < $1",
                cutoff,
            )
    except Exception as db_err:
        logger.error("Expired token cleanup failed: %s", db_err)
        raise ApplicationError(f"Expired token cleanup failed: {db_err}") from db_err

    count = int(status.split()[-1])
    logger.info("Deleted %d expired personal access token(s)", count)
    return {"status": "success", "deleted": {"personal_access_tokens": count}}


def _chunked(ids: list[str], size: int) -> Iterable[list[str]]:
    for i in range(0, len(ids), size):
        yield ids[i : i + size]


@activity.defn(name="hard_delete_expired_accounts_activity")
async def hard_delete_expired_accounts_activity(
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Hard-deletes soft-deleted users/orgs whose grace window has elapsed.

    Args:
        payload: Optional dict with `grace_days` (default 30) and
            `batch_size` (default 200).

    Returns:
        Dict with status and counts of users/orgs hard-deleted.
    """
    payload = payload or {}
    grace_days = int(payload.get("grace_days", 30))
    batch_size = int(payload.get("batch_size", 200))
    grace_cutoff = datetime.now(UTC) - timedelta(days=grace_days)

    pool = await get_db_pool()
    results: dict[str, int] = {}
    try:
        for table in ("users", "orgs"):
            async with pool.acquire() as conn:
                rows = await conn.fetch(
                    f"SELECT id FROM {table} WHERE deleted_at IS NOT NULL AND deleted_at < $1",
                    grace_cutoff,
                )
                ids = [str(row["id"]) for row in rows]
                for chunk in _chunked(ids, batch_size):
                    # FK ON DELETE CASCADE wipes child rows.
                    await conn.execute(
                        f"DELETE FROM {table} WHERE id = ANY($1::uuid[])",
                        chunk,
                    )
                    activity.heartbeat()
            results[table] = len(ids)
    except Exception as db_err:
        logger.error("Hard delete of expired accounts failed: %s", db_err)
        raise ApplicationError(f"Hard delete of expired accounts failed: {db_err}") from db_err

    logger.info(
        "Hard-deleted %d user(s) and %d org(s) soft-deleted before %s",
        results.get("users", 0),
        results.get("orgs", 0),
        grace_cutoff.isoformat(),
    )
    return {
        "status": "success",
        "users_deleted": results.get("users", 0),
        "orgs_deleted": results.get("orgs", 0),
    }
