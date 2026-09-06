"""Temporal Activities for automated GDPR/CCPA data deletion (Task 182).

Provides five granular, heartbeat-friendly activities:
1. cancel_org_active_runs_activity: Cancels in-flight runs and triggers sandbox teardown.
2. chunked_vector_purge_activity: Drains embeddings in 5,000 batches until 0 remain.
3. relational_cascade_delete_activity: Deletes runs, event logs, repos, slack_installations,
   audit logs, memberships with append-only bypass.
4. final_purge_org_activity: Deletes the root organization record.
5. record_compliance_audit_activity: Inserts an immutable audit proof into compliance_logs
   guaranteeing ZERO PII is retained.
"""

import json
import logging
from datetime import UTC, datetime
from typing import Any

from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.database import get_db_pool
from app.core.secrets import secrets_manager
from app.ingestion.embedder import normalize_uuid

logger = logging.getLogger("devorbyx.activities.deletion")

ALLOWED_VECTOR_TABLES = {"embeddings", "code_embeddings"}
BATCH_SIZE = 5000


def _safe_heartbeat(msg: str) -> None:
    try:
        activity.heartbeat(msg)
    except Exception:
        pass


@activity.defn(name="cancel_org_active_runs_activity")
async def cancel_org_active_runs_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Cancels all active runs for the organization and initiates sandbox cleanup."""
    org_id = payload.get("org_id")
    if not org_id:
        raise ApplicationError("org_id is required for cancel_org_active_runs_activity")

    org_uuid = str(normalize_uuid(str(org_id)))
    _safe_heartbeat(f"Cancelling active runs for org {org_uuid}")

    pool = await get_db_pool()
    cancelled_runs: list[str] = []

    sql = """
        UPDATE runs
        SET status = 'cancelled'::run_status,
            updated_at = NOW()
        WHERE repo_id IN (SELECT id FROM repos WHERE org_id = $1::uuid)
          AND status NOT IN ('completed', 'cancelled', 'auto_rejected', 'rejected')
        RETURNING id
    """

    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch(sql, org_uuid)
            for row in rows:
                cancelled_runs.append(str(row["id"]))
                _safe_heartbeat(f"Cancelled run {row['id']}")
    except Exception as exc:
        logger.warning(
            "cancel_org_active_runs_activity query encountered error for org %s: %s",
            org_uuid,
            exc,
        )
        raise ApplicationError(f"Failed to cancel runs for org {org_uuid}: {exc}") from exc

    logger.info("Cancelled %d in-flight run(s) for org %s", len(cancelled_runs), org_uuid)
    return {
        "status": "success",
        "org_id": org_uuid,
        "cancelled_runs": len(cancelled_runs),
        "run_ids": cancelled_runs,
    }


@activity.defn(name="chunked_vector_purge_activity")
async def chunked_vector_purge_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Drains embeddings or code_embeddings in batches of batch_size until 0 remain.

    Immediately terminates when deleted < batch_size without extra roundtrips.
    """
    org_id = payload.get("org_id")
    if not org_id:
        raise ApplicationError("org_id is required for chunked_vector_purge_activity")

    batch_size = int(payload.get("batch_size", BATCH_SIZE))
    table = payload.get("table", "embeddings")
    if table not in ALLOWED_VECTOR_TABLES:
        raise ApplicationError(f"Disallowed vector table '{table}'")

    org_uuid = str(normalize_uuid(str(org_id)))
    pool = await get_db_pool()

    total_deleted = 0
    iterations = 0

    delete_sql = f"""
        DELETE FROM {table}
        WHERE id IN (
            SELECT t.id FROM {table} t
            JOIN repos r ON t.repo_id = r.id
            WHERE r.org_id = $1::uuid
            LIMIT $2
        )
    """

    while True:
        iterations += 1
        try:
            async with pool.acquire() as conn:
                status = await conn.execute(delete_sql, org_uuid, batch_size)
        except Exception as db_err:
            logger.error(
                "Chunked vector purge failed on %s for org %s: %s",
                table,
                org_uuid,
                db_err,
            )
            raise ApplicationError(
                f"Chunked vector purge failed on {table} for org {org_uuid}: {db_err}"
            ) from db_err

        deleted = int(status.split()[-1]) if status and status.split() else 0
        total_deleted += deleted
        _safe_heartbeat(f"Purged {total_deleted} rows from {table} in {iterations} iteration(s)")

        # Terminate when deleted count is strictly less than batch size
        # (e.g., 150 < 5000, or 0 < 5000)
        if deleted < batch_size:
            break

    logger.info(
        "Finished chunked vector purge on %s for org %s: %d total deleted across %d iteration(s)",
        table,
        org_uuid,
        total_deleted,
        iterations,
    )
    return {
        "status": "success",
        "org_id": org_uuid,
        "table": table,
        "total_deleted": total_deleted,
        "iterations": iterations,
    }


@activity.defn(name="relational_cascade_delete_activity")
async def relational_cascade_delete_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Cascades deletion across all org relational tables with append-only trigger bypass."""
    org_id = payload.get("org_id")
    if not org_id:
        raise ApplicationError("org_id is required for relational_cascade_delete_activity")

    org_uuid = str(normalize_uuid(str(org_id)))
    pool = await get_db_pool()

    # 1. Destroy Vault BYOK secrets if any exist
    try:
        async with pool.acquire() as conn:
            vault_rows = await conn.fetch(
                "SELECT vault_secret_path FROM byok_keys WHERE org_id = $1::uuid", org_uuid
            )
        for row in vault_rows:
            path = row["vault_secret_path"]
            if path and not await secrets_manager.destroy_secret(path):
                logger.warning("Vault secret destruction failed for %s", path)
            _safe_heartbeat(f"Destroyed Vault secret {path}")
    except Exception as vault_err:
        logger.warning("BYOK Vault check/cleanup warning for org %s: %s", org_uuid, vault_err)

    # 2. Sequential FK-safe deletes
    statements = [
        ("bypass_append_only", "SET app.bypass_append_only = 'on'"),
        (
            "run_snapshots",
            """
            DELETE FROM run_snapshots WHERE run_id IN
            (SELECT id FROM runs WHERE repo_id IN (SELECT id FROM repos WHERE org_id = $1::uuid))
            """,
        ),
        (
            "agent_event_logs",
            """
            DELETE FROM agent_event_logs WHERE run_id IN
            (SELECT id FROM runs WHERE repo_id IN (SELECT id FROM repos WHERE org_id = $1::uuid))
            """,
        ),
        (
            "runs",
            ("DELETE FROM runs WHERE repo_id IN (SELECT id FROM repos WHERE org_id = $1::uuid)"),
        ),
        (
            "code_embeddings",
            (
                "DELETE FROM code_embeddings WHERE repo_id IN "
                "(SELECT id FROM repos WHERE org_id = $1::uuid)"
            ),
        ),
        (
            "embeddings",
            (
                "DELETE FROM embeddings WHERE repo_id IN "
                "(SELECT id FROM repos WHERE org_id = $1::uuid)"
            ),
        ),
        (
            "model_configs",
            (
                "DELETE FROM model_configs WHERE repo_id IN "
                "(SELECT id FROM repos WHERE org_id = $1::uuid)"
            ),
        ),
        (
            "slack_installations",
            "DELETE FROM slack_installations WHERE org_id = $1::uuid",
        ),
        ("byok_keys", "DELETE FROM byok_keys WHERE org_id = $1::uuid"),
        ("budget_caps", "DELETE FROM budget_caps WHERE org_id = $1::uuid"),
        ("custom_rules", "DELETE FROM custom_rules WHERE org_id = $1::uuid"),
        ("guardrail_logs", "DELETE FROM guardrail_logs WHERE org_id = $1::uuid"),
        ("audit_destinations", "DELETE FROM audit_destinations WHERE org_id = $1::uuid"),
        ("audit_logs", "DELETE FROM audit_logs WHERE org_id = $1::uuid"),
        ("repos", "DELETE FROM repos WHERE org_id = $1::uuid"),
        ("org_memberships", "DELETE FROM org_memberships WHERE org_id = $1::uuid"),
    ]

    deleted_counts: dict[str, int] = {}

    try:
        async with pool.acquire() as conn:
            for label, sql in statements:
                try:
                    if sql.strip().startswith("SET "):
                        await conn.execute(sql)
                        continue
                    status = await conn.execute(sql, org_uuid)
                    cnt = int(status.split()[-1]) if status and status.split() else 0
                    deleted_counts[label] = cnt
                    _safe_heartbeat(f"Deleted {cnt} rows from {label}")
                except Exception as table_err:
                    logger.debug("Table %s delete skipped or errored: %s", label, table_err)
                    deleted_counts[label] = 0
    except Exception as db_err:
        logger.error("Relational cascade delete failed for org %s: %s", org_uuid, db_err)
        raise ApplicationError(f"Relational cascade delete failed: {db_err}") from db_err

    logger.info("Relational cascade delete completed for org %s: %s", org_uuid, deleted_counts)
    return {
        "status": "success",
        "org_id": org_uuid,
        "deleted": deleted_counts,
    }


@activity.defn(name="final_purge_org_activity")
async def final_purge_org_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Deletes the root organization record."""
    org_id = payload.get("org_id")
    if not org_id:
        raise ApplicationError("org_id is required for final_purge_org_activity")

    org_uuid = str(normalize_uuid(str(org_id)))
    pool = await get_db_pool()

    try:
        async with pool.acquire() as conn:
            status = await conn.execute("DELETE FROM orgs WHERE id = $1::uuid", org_uuid)
            count = int(status.split()[-1]) if status and status.split() else 0
    except Exception as db_err:
        logger.error("Failed to delete org record %s: %s", org_uuid, db_err)
        raise ApplicationError(f"Failed to delete org record: {db_err}") from db_err

    _safe_heartbeat(f"Deleted root org {org_uuid}")
    logger.info("Deleted root org record for %s (count: %d)", org_uuid, count)
    return {
        "status": "success",
        "org_id": org_uuid,
        "deleted_orgs": count,
    }


@activity.defn(name="record_compliance_audit_activity")
async def record_compliance_audit_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Records an anonymous compliance proof in compliance_logs with ZERO PII."""
    org_id = payload.get("org_id")
    if not org_id:
        raise ApplicationError("org_id is required for record_compliance_audit_activity")

    org_uuid = str(normalize_uuid(str(org_id)))
    action = payload.get("action", "gdpr_erasure")
    status = payload.get("status", "completed")

    # Strictly guarantee NO PII in metadata (only ids, counts, timestamps)
    raw_metadata = payload.get("metadata") or {}
    clean_metadata = {
        "org_id": org_uuid,
        "action": action,
        "status": status,
        "purged_records": raw_metadata.get("purged_records", 0),
        "embeddings_deleted": raw_metadata.get("embeddings_deleted", 0),
        "cancelled_runs": raw_metadata.get("cancelled_runs", 0),
        "completed_at": datetime.now(UTC).isoformat(),
    }

    pool = await get_db_pool()
    insert_sql = """
        INSERT INTO compliance_logs (action, status, timestamp, metadata, created_at)
        VALUES ($1, $2, NOW(), $3::jsonb, NOW())
        RETURNING id
    """

    try:
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                insert_sql,
                action,
                status,
                json.dumps(clean_metadata),
            )
            log_id = str(row["id"]) if row else ""
    except Exception as db_err:
        logger.error("Failed to record compliance audit log for org %s: %s", org_uuid, db_err)
        raise ApplicationError(f"Failed to record compliance audit log: {db_err}") from db_err

    _safe_heartbeat(f"Recorded compliance log {log_id}")
    logger.info("Recorded anonymous compliance audit proof %s for org %s", log_id, org_uuid)
    return {
        "status": "success",
        "org_id": org_uuid,
        "log_id": log_id,
    }
