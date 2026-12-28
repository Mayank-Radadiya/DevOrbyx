"""Temporal Activities for data retention / GDPR hard purges (Task 105).

Batched deletes so long-running purges stay resumable and heartbeat-friendly:
log pruning drains allowlisted tables in bounded batches, expired tokens are
swept in one statement, and soft-deleted accounts past their grace window are
hard-deleted by id chunks (FK ON DELETE CASCADE removes children).

Task 147 adds on-demand account/org purge activities: vault keys are destroyed
first (never orphaned), then Postgres rows in FK-safe order, then clone dirs.
"""

import asyncio
import logging
import shutil
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from asyncpg import Connection
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.database import get_db_pool
from app.core.secrets import secrets_manager
from app.ingestion.embedder import normalize_uuid
from app.services.repo_cloner import validate_repo_id

logger = logging.getLogger("devorbyx.activities.retention")

TABLES_AND_COLUMNS: dict[str, str] = {
    # NOTE: audit_logs is intentionally EXCLUDED from the destructive prune.
    # Task 184 owns the audit-log lifecycle: a nightly archive moves rows to the
    # immutable S3 bucket and only purges post-upload-confirmation. Scrubbing
    # audit_logs here could destroy un-archived evidence if the archive ever fails.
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


@activity.defn(name="purge_org_data_activity")
async def purge_org_data_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Hard-purges an org: Vault keys first, then repos, PG rows, org row.

    Vault-first ordering is a security invariant: raising on Vault failure lets
    Temporal retry before any Postgres row is touched, so keys are never orphaned.
    Per-repo data (embeddings, clone dirs) reuses the Task 146 purge activity.
    """
    org_id = payload["org_id"]
    pool = await get_db_pool()

    # 0. Capture repo ids up front (rows are gone by step 3).
    async with pool.acquire() as conn:
        repo_rows = await conn.fetch("SELECT id FROM repos WHERE org_id = $1", org_id)
    repo_ids = [str(r["id"]) for r in repo_rows]

    # 1. Destroy Vault BYOK keys BEFORE touching Postgres.
    async with pool.acquire() as conn:
        vault_rows = await conn.fetch(
            "SELECT vault_secret_path FROM byok_keys WHERE org_id = $1", org_id
        )
    for row in vault_rows:
        path = row["vault_secret_path"]
        if not await secrets_manager.destroy_secret(path):
            raise ApplicationError(f"Vault destroy failed for '{path}'; aborting org purge")
        activity.heartbeat()

    # 2. Per-repo purge: cancel runs, wipe embeddings + clone dirs (Task 146).
    for repo_id in repo_ids:
        await cancel_in_flight_runs_activity({"repo_id": repo_id})
        await purge_repo_data_activity({"repo_id": repo_id})
        activity.heartbeat()

    # 3. FK-safe Postgres deletes (bypass append-only trigger for event logs).
    statements = [
        "SET app.bypass_append_only = 'on'",
        (
            "DELETE FROM run_snapshots WHERE run_id IN "
            "(SELECT id FROM runs WHERE repo_id IN (SELECT id FROM repos WHERE org_id = $1))"
        ),
        (
            "DELETE FROM agent_event_logs WHERE run_id IN "
            "(SELECT id FROM runs WHERE repo_id IN (SELECT id FROM repos WHERE org_id = $1))"
        ),
        "DELETE FROM runs WHERE repo_id IN (SELECT id FROM repos WHERE org_id = $1)",
        "DELETE FROM model_configs WHERE repo_id IN (SELECT id FROM repos WHERE org_id = $1)",
        "DELETE FROM byok_keys WHERE org_id = $1",
        "DELETE FROM budget_caps WHERE org_id = $1",
        "DELETE FROM repos WHERE org_id = $1",
    ]
    deleted: dict[str, int] = {}
    try:
        async with pool.acquire() as conn:
            for sql in statements:
                if sql.startswith("SET "):
                    await conn.execute(sql)
                    continue
                status = await conn.execute(sql, org_id)
                deleted[sql.split("FROM ")[1].split(" ")[0]] = int(status.split()[-1])
                activity.heartbeat()
    except Exception as db_err:
        logger.error("Org purge failed for %s: %s", org_id, db_err)
        raise ApplicationError(f"Org purge failed: {db_err}") from db_err

    # 4. Org row last.
    try:
        async with pool.acquire() as conn:
            await conn.execute("DELETE FROM org_memberships WHERE org_id = $1", org_id)
            status = await conn.execute("DELETE FROM orgs WHERE id = $1", org_id)
            deleted["orgs"] = int(status.split()[-1])
    except Exception as db_err:
        logger.error("Org row delete failed for %s: %s", org_id, db_err)
        raise ApplicationError(f"Org row delete failed: {db_err}") from db_err

    logger.info("Purged org %s: %s", org_id, deleted)
    return {"status": "success", "org_id": org_id, "deleted": deleted}


async def _delete_user_rows(conn: Connection, user_id: str) -> None:
    await conn.execute("DELETE FROM org_memberships WHERE user_id = $1", user_id)
    status = await conn.execute("DELETE FROM users WHERE id = $1", user_id)
    if int(status.split()[-1]) == 0:
        raise ApplicationError(f"User {user_id} not found")


async def _purge_user_preserving_organizations(conn: Connection, user_id: str) -> None:
    async with conn.transaction():
        # Serialize departures from co-owned orgs before checking for a remaining owner.
        await conn.fetch(
            """SELECT o.id FROM orgs o
               JOIN org_memberships m ON m.org_id = o.id
               WHERE m.user_id = $1 AND m.role = 'owner' AND o.deleted_at IS NULL
               ORDER BY o.id FOR UPDATE OF o""",
            user_id,
        )
        sole_organizations = await conn.fetch(
            """SELECT m.org_id FROM org_memberships m
               JOIN orgs o ON o.id = m.org_id
               WHERE m.user_id = $1 AND m.role = 'owner' AND o.deleted_at IS NULL
               AND NOT EXISTS (
                   SELECT 1 FROM org_memberships co
                   JOIN users u ON co.user_id = u.id
                   WHERE co.org_id = m.org_id AND co.role = 'owner'
                   AND co.user_id <> m.user_id AND u.deleted_at IS NULL
               )""",
            user_id,
        )
        if sole_organizations:
            raise ApplicationError("Cannot purge account while it is an active org's sole owner")

        await _delete_user_rows(conn, user_id)


@activity.defn(name="purge_user_data_activity")
async def purge_user_data_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Purges a user, with organization preservation for self-service requests."""
    user_id = payload["user_id"]
    pool = await get_db_pool()

    if payload.get("preserve_organizations") is True:
        async with pool.acquire() as conn:
            await _purge_user_preserving_organizations(conn, user_id)
        return {"status": "success", "user_id": user_id, "purged_orgs": []}

    # Previously queued workflows retain their original behavior.
    async with pool.acquire() as conn:
        sole_rows = await conn.fetch(
            """SELECT m.org_id AS org_id FROM org_memberships m
               WHERE m.role = 'owner'
               AND NOT EXISTS (SELECT 1 FROM org_memberships o
                               WHERE o.org_id = m.org_id AND o.role = 'owner'
                               AND o.user_id <> m.user_id)
               AND m.user_id = $1""",
            user_id,
        )
    purged_orgs = []
    for row in sole_rows:
        await purge_org_data_activity({"org_id": str(row["org_id"])})
        purged_orgs.append(str(row["org_id"]))
        activity.heartbeat()

    try:
        async with pool.acquire() as conn:
            await _delete_user_rows(conn, user_id)
    except ApplicationError:
        raise
    except Exception as db_err:
        logger.error("User purge failed for %s: %s", user_id, db_err)
        raise ApplicationError(f"User purge failed: {db_err}") from db_err

    logger.info("Purged user %s (orgs: %s)", user_id, purged_orgs)
    return {"status": "success", "user_id": user_id, "purged_orgs": purged_orgs}


# -----------------------------------------------------------------------------
# Repository Disconnect Retention & Hard Purge Activities (Task 146)
# -----------------------------------------------------------------------------

PURGE_REPO_EMBEDDINGS_SQL = """
    DELETE FROM embeddings
    WHERE repo_id = $1::uuid
"""

PURGE_REPO_CODE_EMBEDDINGS_SQL = """
    DELETE FROM code_embeddings
    WHERE repo_id = $1::uuid
"""

DEACTIVATE_REPO_SQL = """
    UPDATE repos
    SET is_active = false,
        updated_at = NOW()
    WHERE id = $1::uuid
"""

CANCEL_IN_FLIGHT_RUNS_SQL = """
    UPDATE runs
    SET status = 'cancelled'::run_status,
        updated_at = NOW()
    WHERE repo_id = $1::uuid
      AND status NOT IN ('completed', 'cancelled', 'auto_rejected', 'rejected')
    RETURNING id, temporal_workflow_id
"""


def _safe_heartbeat(msg: str) -> None:
    try:
        activity.heartbeat(msg)
    except Exception:
        pass


@activity.defn(name="cancel_in_flight_runs_activity")
async def cancel_in_flight_runs_activity(
    repo_id: str | dict[str, Any],
) -> dict[str, Any]:
    """Cancels any in-flight runs in the database for the given repo_id.

    Returns the list of cancelled run IDs and workflow IDs so the workflow
    can gracefully signal or cancel their executions.
    """
    raw_repo_id = repo_id.get("repo_id") if isinstance(repo_id, dict) else repo_id
    if not raw_repo_id:
        return {
            "status": "success",
            "repo_id": "",
            "cancelled_runs": 0,
            "run_ids": [],
            "workflow_ids": [],
        }

    _safe_heartbeat(f"Cancelling in-flight runs for repo {raw_repo_id}")
    repo_uuid = normalize_uuid(raw_repo_id)

    pool = await get_db_pool()
    cancelled_runs: list[dict[str, Any]] = []

    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch(CANCEL_IN_FLIGHT_RUNS_SQL, repo_uuid)
            for row in rows:
                run_id = str(row["id"])
                wf_id = row.get("temporal_workflow_id") or f"run-{run_id}"
                cancelled_runs.append({"run_id": run_id, "workflow_id": wf_id})
    except Exception as exc:
        logger.warning(
            "cancel_in_flight_runs_activity query failed or table missing for repo %s: %s",
            raw_repo_id,
            exc,
        )
        return {
            "status": "success",
            "repo_id": str(raw_repo_id),
            "cancelled_runs": 0,
            "run_ids": [],
            "workflow_ids": [],
        }

    logger.info(
        "Cancelled %d in-flight run(s) for disconnected repo %s",
        len(cancelled_runs),
        raw_repo_id,
    )
    return {
        "status": "success",
        "repo_id": str(raw_repo_id),
        "cancelled_runs": len(cancelled_runs),
        "run_ids": [r["run_id"] for r in cancelled_runs],
        "workflow_ids": [r["workflow_id"] for r in cancelled_runs],
    }


@activity.defn(name="purge_repo_data_activity")
async def purge_repo_data_activity(
    repo_id: str | dict[str, Any],
) -> dict[str, Any]:
    """Permanently deletes all embeddings, purges local clone directories,

    and marks the repository as inactive (Task 146).
    Idempotent: safe to run multiple times without raising FileNotFoundError
    or crashing if data has already been deleted.
    """
    payload: dict[str, Any] = repo_id if isinstance(repo_id, dict) else {"repo_id": repo_id}
    raw_repo_id = payload.get("repo_id", "")
    clone_path = payload.get("clone_path")
    base_dir = payload.get("base_dir")

    if not raw_repo_id or not str(raw_repo_id).strip():
        raise ApplicationError("repo_id is required for purge_repo_data_activity")

    str_repo_id = str(raw_repo_id).strip()
    clean_repo_id = validate_repo_id(str_repo_id)
    repo_uuid = normalize_uuid(str_repo_id)

    _safe_heartbeat(f"Starting purge for repo {str_repo_id}")

    # 1. Database Purge: Hard delete embeddings from database
    pool = await get_db_pool()
    embeddings_deleted = 0
    code_embeddings_deleted = 0
    repo_deactivated = False

    try:
        async with pool.acquire() as conn:
            # Delete from embeddings table
            res = await conn.execute(PURGE_REPO_EMBEDDINGS_SQL, repo_uuid)
            embeddings_deleted = int(res.split()[-1]) if res and res.split() else 0

            # Delete from code_embeddings table (best effort if exists)
            try:
                res_code = await conn.execute(PURGE_REPO_CODE_EMBEDDINGS_SQL, repo_uuid)
                code_embeddings_deleted = (
                    int(res_code.split()[-1]) if res_code and res_code.split() else 0
                )
            except Exception as code_err:
                logger.debug("code_embeddings purge skipped/failed: %s", code_err)

            # Mark repo inactive in repos table
            try:
                res_repo = await conn.execute(DEACTIVATE_REPO_SQL, repo_uuid)
                repo_updated = int(res_repo.split()[-1]) if res_repo and res_repo.split() else 0
                repo_deactivated = repo_updated > 0
            except Exception as repo_err:
                logger.debug("repo deactivation update skipped/failed: %s", repo_err)
    except Exception as db_err:
        logger.error("Database purge failed for repo %s: %s", str_repo_id, db_err)
        raise ApplicationError(
            f"Database purge failed for repo {str_repo_id}: {db_err}"
        ) from db_err

    _safe_heartbeat(f"Database purged for repo {str_repo_id}, starting file system purge")

    # 2. File System Purge: Locate and delete local shallow clone directories
    deleted_paths: list[str] = []

    def _purge_filesystem() -> None:
        # A) Explicit clone_path if provided
        if clone_path:
            p = Path(clone_path).resolve()
            if p.exists():
                try:
                    if p.is_dir():
                        shutil.rmtree(p, ignore_errors=True)
                    else:
                        p.unlink(missing_ok=True)
                    deleted_paths.append(str(p))
                except Exception as p_err:
                    logger.warning("Could not delete explicit clone_path %s: %s", p, p_err)

        # B) Scan configured CLONE_BASE_DIR (or override base_dir)
        target_base = Path(base_dir or settings.CLONE_BASE_DIR).resolve()
        if target_base.exists() and target_base.is_dir():
            for item in target_base.iterdir():
                # Match clean_repo_id directly, or prefix repo_id_ or repo_id-
                if (
                    item.name == clean_repo_id
                    or item.name.startswith(f"{clean_repo_id}_")
                    or item.name.startswith(f"{clean_repo_id}-")
                ):
                    try:
                        if item.is_dir():
                            shutil.rmtree(item, ignore_errors=True)
                        else:
                            item.unlink(missing_ok=True)
                        deleted_paths.append(str(item))
                    except Exception as item_err:
                        logger.warning(
                            "Could not delete matching clone entry %s: %s", item, item_err
                        )

    await asyncio.to_thread(_purge_filesystem)

    logger.info(
        "Purged repo %s: %d embeddings deleted, %d code_embeddings deleted, "
        "%d paths removed, deactivated=%s",
        str_repo_id,
        embeddings_deleted,
        code_embeddings_deleted,
        len(deleted_paths),
        repo_deactivated,
    )

    return {
        "status": "success",
        "repo_id": str_repo_id,
        "embeddings_deleted": embeddings_deleted,
        "code_embeddings_deleted": code_embeddings_deleted,
        "files_cleaned": deleted_paths,
        "repo_deactivated": repo_deactivated,
    }
