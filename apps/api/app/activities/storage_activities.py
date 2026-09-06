"""Temporal Activities for SOC 2 audit-log cold storage (Task 184).

Implements the Extract / Transform / Load + verified purge contract:
1. extract_archivable_batches_activity  — reads rows older than the retention
   window grouped by (source table, org_id, year, month).
2. upload_archive_batch_activity         — re-selects that partition, gzips it
   to JSON Lines, PUTs the `.jsonl.gz` to the immutable S3 bucket, and verifies
   the server ETag before returning the confirmed row ids.
3. purge_archived_batches_activity       — issues the SQL DELETE only for
   uploads whose response carried a verified ETag.

The Temporal worker's S3 credentials are scoped to s3:PutObject ONLY (no
DeleteObject) at the IAM level; the bucket has Object Lock (WORM) enabled, so
a successful upload is tamper-evident and unrecoverable-deletable.
"""

import gzip
import json
import logging
import os
import uuid as uuid_module
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.activities.data_export import generate_presigned_s3_url
from app.core.config import settings
from app.core.database import get_db_pool

logger = logging.getLogger("devorbyx.activities.storage_archive")

AUDIT_LOGS = "audit_logs"
COMPLIANCE_LOGS = "compliance_logs"

# Allowlist — table/column names interpolated into SQL only from these constants.
ARCHIVE_TABLES: dict[str, str] = {
    AUDIT_LOGS: "created_at",
    COMPLIANCE_LOGS: "created_at",
}

# compliance_logs has no org_id column; system-level records archive under this.
SYSTEM_ORG_ID = "system"

AUDIT_SOURCE_KEY_PREFIX = "audit-logs"
COMPLIANCE_SOURCE_KEY_PREFIX = "compliance-logs"


class UploadFailedError(ApplicationError):
    """Raised when an S3 upload is not explicitly confirmed by a 200 + ETag."""

    def __init__(self, message: str) -> None:
        super().__init__(message)


def _json_serial(obj: Any) -> Any:
    """JSON serializer for values asyncpg returns (uuid, datetime, Decimal, bytes)."""
    if isinstance(obj, (datetime, date)):
        return obj.isoformat()
    if isinstance(obj, bytes):
        return obj.decode("utf-8", errors="replace")
    if isinstance(obj, uuid_module.UUID):
        return str(obj)
    raise TypeError(f"Type {type(obj)} not serializable")


def _archive_config() -> dict[str, str | None]:
    """Resolves archive bucket + credentials from settings, allowing env override."""
    return {
        "bucket": (
            getattr(settings, "S3_ARCHIVE_BUCKET", None)
            or os.getenv("S3_ARCHIVE_BUCKET")
            or "devorbyx-audit-archive"
        ),
        "endpoint_url": getattr(settings, "S3_ARCHIVE_ENDPOINT_URL", None)
        or os.getenv("S3_ARCHIVE_ENDPOINT_URL")
        or None,
        "region": getattr(settings, "S3_ARCHIVE_REGION", None) or "us-east-1",
        "access_key": getattr(settings, "S3_ARCHIVE_ACCESS_KEY", None)
        or os.getenv("S3_ARCHIVE_ACCESS_KEY")
        or None,
        "secret_key": getattr(settings, "S3_ARCHIVE_SECRET_KEY", None)
        or os.getenv("S3_ARCHIVE_SECRET_KEY")
        or None,
    }


def _source_key_prefix(source: str) -> str:
    return AUDIT_SOURCE_KEY_PREFIX if source == AUDIT_LOGS else COMPLIANCE_SOURCE_KEY_PREFIX


def archive_key(source: str, org_id: str, year: int, month: int) -> str:
    """Logical S3 key: `audit-logs/org_<org>/<yyyy>/<mm>/logs.jsonl.gz`."""
    prefix = _source_key_prefix(source)
    return f"{prefix}/org_{org_id}/{year:04d}/{month:02d}/logs.jsonl.gz"


# ---------------------------------------------------------------------------
# Extract
# ---------------------------------------------------------------------------


@activity.defn(name="extract_archivable_batches_activity")
async def extract_archivable_batches_activity(
    payload: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Discovers which (source, org, month) partitions hold rows past the window.

    Queries the minimum/maximum created_at per org and month grouping; rows are
    NOT selected here (the upload activity re-selects to avoid holding them in
    memory). Returns an empty list when nothing has crossed the threshold — the
    workflow then exits without touching S3 or executing any DELETE.
    """
    payload = payload or {}
    retention_days = int(payload.get("retention_days", settings.AUDIT_ARCHIVE_RETENTION_DAYS))
    cutoff = datetime.now(UTC) - timedelta(days=retention_days)

    pool = await get_db_pool()
    batches: list[dict[str, Any]] = []
    for source, col in ARCHIVE_TABLES.items():
        # compliance_logs has no org_id column; its archived partitions are keyed
        # under the SYSTEM_ORG_ID sentinel (already text, read as str(row["org_id"])).
        select_org = "org_id" if source == AUDIT_LOGS else f"'{SYSTEM_ORG_ID}'::text AS org_id"
        sql = (
            f"SELECT {select_org}, EXTRACT(YEAR FROM {col})::int AS year, "
            f"EXTRACT(MONTH FROM {col})::int AS month, "
            f"COUNT(*)::int AS row_count "
            f"FROM {source} WHERE {col} < $1 "
            f"GROUP BY 1, 2, 3 ORDER BY 2, 3"
        )
        try:
            async with pool.acquire() as conn:
                rows = await conn.fetch(sql, cutoff)
        except Exception as db_err:
            logger.error("Extract query failed on %s: %s", source, db_err)
            raise ApplicationError(f"Extract query failed on {source}: {db_err}") from db_err

        for row in rows:
            org_id = str(row["org_id"])
            batches.append(
                {
                    "source": source,
                    "org_id": org_id,
                    "year": int(row["year"]),
                    "month": int(row["month"]),
                    "row_count": int(row["row_count"]),
                }
            )
        activity.heartbeat()

    logger.info(
        "Discovered %d archivable partition(s) older than %s", len(batches), cutoff.isoformat()
    )
    return batches


# ---------------------------------------------------------------------------
# Transform & Load
# ---------------------------------------------------------------------------


@activity.defn(name="upload_archive_batch_activity")
async def upload_archive_batch_activity(
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Gzips one partition to JSON Lines and uploads it to immutable S3.

    Verifies the completed PUT (HTTP 200/201 returning an ETag) before reporting
    success. Any failure raises UploadFailedError so the workflow retries and
    never proceeds to purge. Empty re-select => returns "uploaded": False and
    creates no file (empty-batch edge case).
    """
    source = payload["source"]
    org_id = payload["org_id"]
    year = int(payload["year"])
    month = int(payload["month"])
    retention_days = int(payload.get("retention_days", settings.AUDIT_ARCHIVE_RETENTION_DAYS))
    col = ARCHIVE_TABLES[source]
    cutoff = datetime.now(UTC) - timedelta(days=retention_days)

    pool = await get_db_pool()
    try:
        async with pool.acquire() as conn:
            if source == AUDIT_LOGS:
                rows = await conn.fetch(
                    f"SELECT * FROM {source} WHERE org_id = $1 AND {col} < $2 "
                    f"AND EXTRACT(YEAR FROM {col}) = $3 AND EXTRACT(MONTH FROM {col}) = $4",
                    org_id,
                    cutoff,
                    year,
                    month,
                )
            else:
                rows = await conn.fetch(
                    f"SELECT * FROM {source} WHERE {col} < $1 "
                    f"AND EXTRACT(YEAR FROM {col}) = $2 AND EXTRACT(MONTH FROM {col}) = $3",
                    cutoff,
                    year,
                    month,
                )
    except Exception as db_err:
        logger.error(
            "Row re-select failed for %s:%s/%d/%02d — %s", source, org_id, year, month, db_err
        )
        raise ApplicationError(
            f"Archive row re-select failed for {source} {org_id}/{year}/{month}: {db_err}"
        ) from db_err

    if not rows:
        logger.info(
            "No rows in %s partition %s/%d/%02d; skipping upload", source, org_id, year, month
        )
        activity.heartbeat("empty partition")
        return {
            "status": "skipped",
            "source": source,
            "org_id": org_id,
            "year": year,
            "month": month,
            "uploaded": False,
            "etag": None,
            "row_ids": [],
            "key": archive_key(source, org_id, year, month),
        }

    row_ids = [str(r["id"]) for r in rows]
    jsonl_lines = [
        json.dumps(
            {k: v for k, v in dict(r).items() if not k.startswith("_")},
            default=_json_serial,
        )
        for r in rows
    ]
    body = gzip.compress("\n".join(jsonl_lines).encode("utf-8"))

    key = archive_key(source, org_id, year, month)
    cfg = _archive_config()
    bucket: str = cfg["bucket"] or "devorbyx-audit-archive"  # type: ignore[assignment]

    # Upload via the S3 provider directly using a presigned PUT (SigV4). The
    # worker IAM policy grants only PutObject, enforcing immutability.
    presigned = generate_presigned_s3_url(
        bucket=bucket,
        key=key,
        region=cfg["region"] or "us-east-1",  # type: ignore[arg-type]
        access_key=cfg["access_key"],
        secret_key=cfg["secret_key"],
        endpoint_url=cfg["endpoint_url"],
        method="PUT",
    )

    headers = {
        "Content-Type": "application/gzip",
        "x-amz-server-side-encryption": "AES256",
    }

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.put(presigned, content=body, headers=headers)
    except httpx.HTTPError as http_err:
        logger.error("S3 PUT network failure for %s: %s", key, http_err)
        raise UploadFailedError(f"S3 upload of {key} failed: {http_err}") from http_err

    if resp.status_code >= 400:
        logger.error("S3 PUT %s returned HTTP %d: %s", key, resp.status_code, resp.text[:300])
        raise UploadFailedError(
            f"S3 upload of {key} returned HTTP {resp.status_code}: {resp.text[:200]}"
        )

    etag = resp.headers.get("etag") or resp.headers.get("ETag")
    if not etag:
        logger.error(
            "S3 PUT %s returned %d but no ETag header — upload unconfirmed", key, resp.status_code
        )
        raise UploadFailedError(f"S3 upload of {key} returned no ETag — upload not confirmed")

    logger.info(
        "Archived %d rows to s3://%s/%s (etag=%s)",
        len(row_ids),
        bucket,
        key,
        etag,
    )
    activity.heartbeat(f"uploaded {key}")

    return {
        "status": "uploaded",
        "source": source,
        "org_id": org_id,
        "year": year,
        "month": month,
        "uploaded": True,
        "etag": etag,
        "row_ids": row_ids,
        "key": key,
        "size_bytes": len(body),
    }


# ---------------------------------------------------------------------------
# Purge (only confirmed uploads)
# ---------------------------------------------------------------------------


@activity.defn(name="purge_archived_batches_activity")
async def purge_archived_batches_activity(
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Deletes archived rows only for uploads the S3 PUT explicitly confirmed.

    Each upload dict must carry `uploaded: True` plus a non-empty `etag` and a
    non-empty `row_ids`. Uploads missing those markers (failed/skipped) are
    never deleted — a failure halfway through cannot lose audit data.
    """
    uploads = payload.get("uploads") or []
    pool = await get_db_pool()

    deleted: dict[str, int] = {}
    try:
        async with pool.acquire() as conn:
            for upload in uploads:
                if not (upload.get("uploaded") and upload.get("etag") and upload.get("row_ids")):
                    logger.info(
                        "Skipping purge for unconfirmed upload %s/%s",
                        upload.get("source"),
                        upload.get("key"),
                    )
                    continue
                source = upload["source"]
                ids = upload["row_ids"]
                status = await conn.execute(
                    f"DELETE FROM {source} WHERE id = ANY($1::uuid[])",
                    ids,
                )
                deleted[source] = deleted.get(source, 0) + int(status.split()[-1])
                activity.heartbeat(f"purged {len(ids)} from {source}")
    except Exception as db_err:
        logger.error("Archived-row purge failed: %s", db_err)
        raise ApplicationError(f"Archived-row purge failed: {db_err}") from db_err

    logger.info("Purged archived rows: %s", deleted)
    return {"status": "success", "deleted": deleted}
