"""Temporal Activities for auditing ephemeral data retention SLA violations (Task 148).

Read-only activities that audit the database and filesystem for:
1. Disconnected repositories (is_active = false) older than 24 hours that still
   have rows in embeddings or code_embeddings, or leftover clone directories on disk.
2. Soft-deleted or deleted accounts/orgs older than 24 hours that still have
   byok_keys, runs, or embeddings.
3. Orphaned child records whose parent org/repo was hard-deleted mid-cascade.

Emits critical alerts if violations are detected, before the workflow enqueues
remediation purges.
"""

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.database import get_db_pool
from app.services.repo_cloner import validate_repo_id

logger = logging.getLogger("devorbyx.activities.audit")


def _safe_heartbeat(msg: str) -> None:
    try:
        activity.heartbeat(msg)
    except Exception:
        pass


@activity.defn(name="audit_orphaned_data_activity")
async def audit_orphaned_data_activity(
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Read-only audit querying DB and filesystem for retention SLA violations.

    Finds:
    - Inactive repos (is_active = false) disconnected > 24 hours ago that still
      have embeddings or clone directories on disk.
    - Soft-deleted or deleted orgs older than 24 hours that still have byok_keys,
      runs, or embeddings.
    - Orphaned embeddings or runs with invalid/missing parent entities.

    Args:
        payload: Optional dict with:
            - `cutoff_hours`: SLA threshold in hours (default: 24).
            - `base_dir`: Base clone directory override (default: settings.CLONE_BASE_DIR).

    Returns:
        Dict containing violation records, counts, and lists of orphaned IDs.
    """
    payload = payload or {}
    cutoff_hours = int(payload.get("cutoff_hours", 24))
    base_dir = payload.get("base_dir")

    now_utc = datetime.now(UTC)
    cutoff = now_utc - timedelta(hours=cutoff_hours)

    logger.info(
        "Starting audit_orphaned_data_activity with cutoff %s (older than %d hours)",
        cutoff.isoformat(),
        cutoff_hours,
    )
    _safe_heartbeat("Starting database retention audit")

    pool = await get_db_pool()

    orphaned_repos: list[dict[str, Any]] = []
    orphaned_orgs: list[dict[str, Any]] = []
    orphaned_repo_ids_set: set[str] = set()
    orphaned_org_ids_set: set[str] = set()

    # -------------------------------------------------------------------------
    # 1. Audit Disconnected Repositories Older than 24h
    # -------------------------------------------------------------------------
    inactive_repos_in_db: list[dict[str, Any]] = []
    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT id::text AS repo_id, org_id::text AS org_id, updated_at
                FROM repos
                WHERE is_active = false
                  AND updated_at < $1
                """,
                cutoff,
            )
            inactive_repos_in_db = [dict(r) for r in rows]
    except Exception as exc:
        logger.error("Failed to query inactive repos: %s", exc)
        raise ApplicationError(f"Database error while querying inactive repos: {exc}") from exc

    inactive_repo_ids = [r["repo_id"] for r in inactive_repos_in_db]
    logger.debug(
        "Found %d inactive repo(s) older than %s", len(inactive_repo_ids), cutoff.isoformat()
    )

    # Check database embeddings for inactive repos
    embeddings_by_repo: dict[str, int] = {}
    code_embeddings_by_repo: dict[str, int] = {}

    if inactive_repo_ids:
        try:
            async with pool.acquire() as conn:
                emb_rows = await conn.fetch(
                    """
                    SELECT repo_id::text, COUNT(*)::int AS cnt
                    FROM embeddings
                    WHERE repo_id = ANY($1::uuid[])
                    GROUP BY repo_id
                    """,
                    inactive_repo_ids,
                )
                for r in emb_rows:
                    embeddings_by_repo[str(r["repo_id"])] = int(r["cnt"])
        except Exception as exc:
            logger.error("Failed to query embeddings for inactive repos: %s", exc)
            raise ApplicationError(f"Database error while querying embeddings: {exc}") from exc

        # Best effort check on code_embeddings if table exists
        try:
            async with pool.acquire() as conn:
                code_rows = await conn.fetch(
                    """
                    SELECT repo_id::text, COUNT(*)::int AS cnt
                    FROM code_embeddings
                    WHERE repo_id = ANY($1::uuid[])
                    GROUP BY repo_id
                    """,
                    inactive_repo_ids,
                )
                for r in code_rows:
                    code_embeddings_by_repo[str(r["repo_id"])] = int(r["cnt"])
        except Exception as exc:
            logger.debug("code_embeddings check skipped or failed: %s", exc)

    _safe_heartbeat("Checking filesystem for leftover repo clone directories")

    # Check filesystem for leftover clone directories for inactive repos
    disk_violations_by_repo: dict[str, list[str]] = {}

    def _check_filesystem() -> None:
        target_base = Path(base_dir or settings.CLONE_BASE_DIR).resolve()
        if not target_base.exists() or not target_base.is_dir():
            return

        for item in target_base.iterdir():
            for repo_id in inactive_repo_ids:
                clean_id = validate_repo_id(repo_id)
                if (
                    item.name == clean_id
                    or item.name.startswith(f"{clean_id}_")
                    or item.name.startswith(f"{clean_id}-")
                ):
                    disk_violations_by_repo.setdefault(repo_id, []).append(str(item))

    await asyncio.to_thread(_check_filesystem)

    # Collect repo violations
    for r in inactive_repos_in_db:
        r_id = r["repo_id"]
        e_cnt = embeddings_by_repo.get(r_id, 0)
        ce_cnt = code_embeddings_by_repo.get(r_id, 0)
        disk_dirs = disk_violations_by_repo.get(r_id, [])

        if e_cnt > 0 or ce_cnt > 0 or len(disk_dirs) > 0:
            orphaned_repo_ids_set.add(r_id)
            reasons = []
            if e_cnt > 0:
                reasons.append(f"{e_cnt} embeddings row(s)")
            if ce_cnt > 0:
                reasons.append(f"{ce_cnt} code_embeddings row(s)")
            if disk_dirs:
                reasons.append(f"{len(disk_dirs)} clone folder(s) on disk")

            orphaned_repos.append(
                {
                    "repo_id": r_id,
                    "org_id": r.get("org_id"),
                    "updated_at": r["updated_at"].isoformat() if r.get("updated_at") else None,
                    "embeddings_count": e_cnt,
                    "code_embeddings_count": ce_cnt,
                    "disk_folders": disk_dirs,
                    "reason": "; ".join(reasons),
                }
            )

    # Also detect any orphaned embeddings referencing completely non-existent repos
    try:
        async with pool.acquire() as conn:
            missing_repo_embs = await conn.fetch(
                """
                SELECT repo_id::text, COUNT(*)::int AS cnt
                FROM embeddings
                WHERE repo_id NOT IN (SELECT id FROM repos)
                GROUP BY repo_id
                """
            )
            for r in missing_repo_embs:
                r_id = str(r["repo_id"])
                cnt = int(r["cnt"])
                if r_id not in orphaned_repo_ids_set:
                    orphaned_repo_ids_set.add(r_id)
                    orphaned_repos.append(
                        {
                            "repo_id": r_id,
                            "org_id": None,
                            "updated_at": None,
                            "embeddings_count": cnt,
                            "code_embeddings_count": 0,
                            "disk_folders": [],
                            "reason": f"{cnt} embeddings row(s) with non-existent parent repo",
                        }
                    )
    except Exception as exc:
        logger.debug("Check for missing repo embeddings skipped/failed: %s", exc)

    _safe_heartbeat("Checking orgs and accounts for orphaned data")

    # -------------------------------------------------------------------------
    # 2. Audit Accounts / Orgs SLA Violations
    # -------------------------------------------------------------------------
    # Check for:
    # A) byok_keys without valid parent org (soft-deleted > 24h or missing from orgs)
    try:
        async with pool.acquire() as conn:
            byok_orphans = await conn.fetch(
                """
                SELECT b.org_id::text AS org_id, COUNT(*)::int AS cnt
                FROM byok_keys b
                WHERE b.org_id IN (
                    SELECT id FROM orgs WHERE deleted_at IS NOT NULL AND deleted_at < $1
                )
                OR b.org_id NOT IN (SELECT id FROM orgs)
                GROUP BY b.org_id
                """,
                cutoff,
            )
            for r in byok_orphans:
                o_id = str(r["org_id"])
                orphaned_org_ids_set.add(o_id)
                orphaned_orgs.append(
                    {
                        "org_id": o_id,
                        "byok_keys_count": int(r["cnt"]),
                        "runs_count": 0,
                        "embeddings_count": 0,
                        "reason": (
                            f"{r['cnt']} unpurged BYOK key(s) with deleted or missing parent org"
                        ),
                    }
                )
    except Exception as exc:
        logger.warning("Audit for orphaned byok_keys encountered error: %s", exc)

    # B) runs without valid parent org (parent org soft-deleted > 24h or missing)
    try:
        async with pool.acquire() as conn:
            run_orphans = await conn.fetch(
                """
                SELECT r.org_id::text AS org_id, COUNT(*)::int AS cnt
                FROM runs run
                JOIN repos r ON run.repo_id = r.id
                WHERE r.org_id IN (
                    SELECT id FROM orgs WHERE deleted_at IS NOT NULL AND deleted_at < $1
                )
                OR r.org_id NOT IN (SELECT id FROM orgs)
                GROUP BY r.org_id
                """,
                cutoff,
            )
            for r in run_orphans:
                o_id = str(r["org_id"])
                orphaned_org_ids_set.add(o_id)
                existing = next((item for item in orphaned_orgs if item["org_id"] == o_id), None)
                if existing:
                    existing["runs_count"] = int(r["cnt"])
                    existing["reason"] += f"; {r['cnt']} run(s) found"
                else:
                    orphaned_orgs.append(
                        {
                            "org_id": o_id,
                            "byok_keys_count": 0,
                            "runs_count": int(r["cnt"]),
                            "embeddings_count": 0,
                            "reason": f"{r['cnt']} run(s) with deleted or missing parent org",
                        }
                    )
    except Exception as exc:
        logger.warning("Audit for orphaned runs encountered error: %s", exc)

    # C) embeddings without valid parent org
    try:
        async with pool.acquire() as conn:
            emb_org_orphans = await conn.fetch(
                """
                SELECT r.org_id::text AS org_id, COUNT(*)::int AS cnt
                FROM embeddings e
                JOIN repos r ON e.repo_id = r.id
                WHERE r.org_id IN (
                    SELECT id FROM orgs WHERE deleted_at IS NOT NULL AND deleted_at < $1
                )
                OR r.org_id NOT IN (SELECT id FROM orgs)
                GROUP BY r.org_id
                """,
                cutoff,
            )
            for r in emb_org_orphans:
                o_id = str(r["org_id"])
                orphaned_org_ids_set.add(o_id)
                existing = next((item for item in orphaned_orgs if item["org_id"] == o_id), None)
                if existing:
                    existing["embeddings_count"] = int(r["cnt"])
                    existing["reason"] += f"; {r['cnt']} embedding row(s) found"
                else:
                    orphaned_orgs.append(
                        {
                            "org_id": o_id,
                            "byok_keys_count": 0,
                            "runs_count": 0,
                            "embeddings_count": int(r["cnt"]),
                            "reason": f"{r['cnt']} embedding(s) with deleted or missing parent org",
                        }
                    )
    except Exception as exc:
        logger.warning("Audit for orphaned embeddings by org encountered error: %s", exc)

    orphaned_repo_ids = sorted(orphaned_repo_ids_set)
    orphaned_org_ids = sorted(orphaned_org_ids_set)
    violations_found = bool(orphaned_repo_ids or orphaned_org_ids)

    logger.info(
        "Audit completed: violations_found=%s, orphaned_repos=%d, orphaned_orgs=%d",
        violations_found,
        len(orphaned_repo_ids),
        len(orphaned_org_ids),
    )

    return {
        "status": "success",
        "cutoff": cutoff.isoformat(),
        "violations_found": violations_found,
        "orphaned_repos": orphaned_repos,
        "orphaned_orgs": orphaned_orgs,
        "orphaned_repo_ids": orphaned_repo_ids,
        "orphaned_org_ids": orphaned_org_ids,
    }


@activity.defn(name="emit_retention_alert_activity")
async def emit_retention_alert_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Emits high-severity critical alert for retention SLA violations.

    Logs a CRITICAL message to be caught by Sentry, Datadog, or platform loggers,
    including the specific IDs of un-purged repositories and organizations.
    """
    orphaned_repo_ids = payload.get("orphaned_repo_ids", [])
    orphaned_org_ids = payload.get("orphaned_org_ids", [])
    details = payload.get("details", {})

    msg = (
        f"CRITICAL [Retention SLA Violation]: Ephemeral Brain retention policy violated! "
        f"Data exceeding 24h SLA detected. "
        f"Orphaned repo IDs: {orphaned_repo_ids}; "
        f"Orphaned org IDs: {orphaned_org_ids}. "
        f"Details: {details}"
    )
    logger.critical(msg)

    # If Sentry SDK is initialized, capture as fatal message
    try:
        import sentry_sdk

        if sentry_sdk.is_initialized():
            sentry_sdk.capture_message(msg, level="fatal")
    except Exception as exc:
        logger.debug("Sentry capture skipped: %s", exc)

    return {
        "status": "alert_emitted",
        "severity": "critical",
        "message": msg,
        "orphaned_repo_ids": orphaned_repo_ids,
        "orphaned_org_ids": orphaned_org_ids,
    }
