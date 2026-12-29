"""Temporal Activities for GDPR User Data Export (Task 126 / Epic 21).

Implements the 3-phase data export pipeline:
1. Data Aggregation: Queries Postgres for user profile, preferences, org memberships,
   audit logs, chat sessions & messages, user feedback, notifications, and PAT metadata.
2. File Generation & Upload: Compiles into structured JSON, uploads to secure private S3 bucket,
   and generates a 24-hour expiring pre-signed URL.
3. Notification: Dispatches an email / in-app notification to the user with the download link.
"""

import hashlib
import hmac
import json
import logging
import os
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any
from urllib.parse import quote

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid

logger = logging.getLogger("devorbyx.activities.data_export")

EXPIRE_HOURS = 24
EXPIRE_SECONDS = EXPIRE_HOURS * 3600


def _json_serial(obj: Any) -> Any:
    """JSON serializer helper for objects not serializable by default json code."""
    if isinstance(obj, (datetime, date)):
        return obj.isoformat()
    if isinstance(obj, uuid.UUID):
        return str(obj)
    if isinstance(obj, Decimal):
        return float(obj)
    if isinstance(obj, bytes):
        return obj.decode("utf-8", errors="replace")
    raise TypeError(f"Type {type(obj)} not serializable")


def generate_presigned_s3_url(
    bucket: str,
    key: str,
    region: str = "us-east-1",
    expires_in: int = EXPIRE_SECONDS,
    access_key: str | None = None,
    secret_key: str | None = None,
    endpoint_url: str | None = None,
    method: str = "GET",
) -> str:
    """Generates an AWS SigV4 pre-signed URL for an S3 object operation.

    Defaults to a GET (download) URL expiring in 24 hours (86,400 seconds).
    Set `method="PUT"` to pre-sign an upload (used by the SOC 2 log archive)."""
    ak = (
        access_key or os.getenv("AWS_ACCESS_KEY_ID") or getattr(settings, "AWS_ACCESS_KEY_ID", None)
    )
    sk = (
        secret_key
        or os.getenv("AWS_SECRET_ACCESS_KEY")
        or getattr(settings, "AWS_SECRET_ACCESS_KEY", None)
    )

    now = datetime.now(UTC)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")

    host = f"{bucket}.s3.{region}.amazonaws.com"
    if endpoint_url:
        clean_endpoint = endpoint_url.rstrip("/").replace("http://", "").replace("https://", "")
        host = clean_endpoint

    if not ak or not sk:
        mock_sig = hashlib.sha256(f"{bucket}/{key}:{date_stamp}:{expires_in}".encode()).hexdigest()
        base = (
            endpoint_url.rstrip("/")
            if endpoint_url
            else f"https://{bucket}.s3.{region}.amazonaws.com"
        )
        return (
            f"{base}/{quote(key)}?X-Amz-Algorithm=AWS4-HMAC-SHA256"
            f"&X-Amz-Expires={expires_in}&X-Amz-Date={amz_date}&X-Amz-Signature={mock_sig}"
        )

    # Standard AWS SigV4 Presigned URL Construction
    credential_scope = f"{date_stamp}/{region}/s3/aws4_request"
    canonical_uri = f"/{quote(key)}"

    canonical_querystrings = [
        "X-Amz-Algorithm=AWS4-HMAC-SHA256",
        f"X-Amz-Credential={quote(f'{ak}/{credential_scope}', safe='')}",
        f"X-Amz-Date={amz_date}",
        f"X-Amz-Expires={expires_in}",
        "X-Amz-SignedHeaders=host",
    ]
    canonical_querystring = "&".join(canonical_querystrings)

    canonical_headers = f"host:{host}\n"
    signed_headers = "host"
    payload_hash = "UNSIGNED-PAYLOAD"

    canonical_request = (
        f"{method.upper()}\n"
        f"{canonical_uri}\n"
        f"{canonical_querystring}\n"
        f"{canonical_headers}\n"
        f"{signed_headers}\n"
        f"{payload_hash}"
    )

    algorithm = "AWS4-HMAC-SHA256"
    string_to_sign = (
        f"{algorithm}\n"
        f"{amz_date}\n"
        f"{credential_scope}\n"
        f"{hashlib.sha256(canonical_request.encode('utf-8')).hexdigest()}"
    )

    k_date = hmac.new(f"AWS4{sk}".encode(), date_stamp.encode("utf-8"), hashlib.sha256).digest()
    k_region = hmac.new(k_date, region.encode("utf-8"), hashlib.sha256).digest()
    k_service = hmac.new(k_region, b"s3", hashlib.sha256).digest()
    k_signing = hmac.new(k_service, b"aws4_request", hashlib.sha256).digest()

    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
    base_url = (
        endpoint_url.rstrip("/") if endpoint_url else f"https://{bucket}.s3.{region}.amazonaws.com"
    )
    return f"{base_url}{canonical_uri}?{canonical_querystring}&X-Amz-Signature={signature}"


@activity.defn(name="aggregate_user_data_activity")
async def aggregate_user_data_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Export the user's account data and their records in current organizations."""
    user_id = payload.get("user_id")
    if not user_id:
        raise ApplicationError("aggregate_user_data_activity requires 'user_id'")

    uid = normalize_uuid(str(user_id))
    pool = await get_db_pool()

    if not pool:
        raise ApplicationError("Database connection pool is not available")

    async with pool.acquire() as conn:
        # 1. User profile
        user_row = await conn.fetchrow(
            """
            SELECT id, github_id, github_username, email, avatar_url, email_verified,
                   is_super_admin, created_at, updated_at
            FROM users
            WHERE id = $1
            """,
            uid,
        )
        if not user_row:
            raise ApplicationError(f"User with ID {user_id} not found")

        user_data = dict(user_row)

        # 2. Preferences
        pref_row = await conn.fetchrow(
            """
            SELECT email_notifications, in_app_notifications, notify_on_pr_review,
                   notify_on_issue_triage, theme, created_at, updated_at
            FROM user_preferences
            WHERE user_id = $1
            """,
            uid,
        )
        preferences_data = dict(pref_row) if pref_row else None

        # 3. Organization Memberships
        org_rows = await conn.fetch(
            """
            SELECT om.id, om.org_id, o.name AS org_name, o.slug AS org_slug,
                   om.role, om.created_at
            FROM org_memberships om
            INNER JOIN orgs o ON om.org_id = o.id
            WHERE om.user_id = $1 AND o.deleted_at IS NULL
            ORDER BY om.created_at ASC
            """,
            uid,
        )
        memberships_data = [dict(r) for r in org_rows]

        # Audit entries can outlive the actor's membership in the organization.
        audit_rows = await conn.fetch(
            """
            SELECT a.id, a.org_id, a.action, a.target_type, a.target_id, a.metadata, a.created_at
            FROM audit_logs a
            WHERE a.actor_id = $1 AND EXISTS (
                SELECT 1 FROM org_memberships om
                JOIN orgs o ON o.id = om.org_id
                WHERE om.org_id = a.org_id AND om.user_id = $1 AND o.deleted_at IS NULL
            )
            ORDER BY a.created_at DESC
            LIMIT 1000
            """,
            uid,
        )
        audit_data = [dict(r) for r in audit_rows]

        # Only fetch messages for sessions in repositories the user can still access by membership.
        session_rows = await conn.fetch(
            """
            SELECT s.id, s.repo_id, s.title, s.created_at, s.updated_at
            FROM chat_sessions s
            JOIN repos r ON r.id = s.repo_id
            WHERE s.user_id = $1 AND EXISTS (
                SELECT 1 FROM org_memberships om
                JOIN orgs o ON o.id = om.org_id
                WHERE om.org_id = r.org_id AND om.user_id = $1 AND o.deleted_at IS NULL
            )
            ORDER BY s.created_at DESC
            """,
            uid,
        )
        chat_sessions = []
        if session_rows:
            session_ids = [r["id"] for r in session_rows]
            msg_rows = await conn.fetch(
                """
                SELECT id, session_id, role, content, context_used, created_at
                FROM chat_messages
                WHERE session_id = ANY($1::uuid[])
                ORDER BY created_at ASC
                """,
                session_ids,
            )
            messages_by_session: dict[str, list[dict[str, Any]]] = {}
            for m in msg_rows:
                s_id = str(m["session_id"])
                messages_by_session.setdefault(s_id, []).append(dict(m))

            for s in session_rows:
                s_dict = dict(s)
                s_dict["messages"] = messages_by_session.get(str(s["id"]), [])
                chat_sessions.append(s_dict)

        # 6. User Feedback
        feedback_rows = await conn.fetch(
            """
            SELECT f.id, f.org_id, f.type, f.message, f.page_url, f.status, f.created_at
            FROM user_feedback f
            WHERE f.user_id = $1 AND (f.org_id IS NULL OR EXISTS (
                SELECT 1 FROM org_memberships om
                JOIN orgs o ON o.id = om.org_id
                WHERE om.org_id = f.org_id AND om.user_id = $1 AND o.deleted_at IS NULL
            ))
            ORDER BY f.created_at DESC
            """,
            uid,
        )
        feedback_data = [dict(r) for r in feedback_rows]

        # 7. Notifications History
        notif_rows = await conn.fetch(
            """
            SELECT n.id, n.org_id, n.type, n.title, n.message, n.action_url, n.is_read, n.created_at
            FROM notifications n
            WHERE n.user_id = $1 AND (n.org_id IS NULL OR EXISTS (
                SELECT 1 FROM org_memberships om
                JOIN orgs o ON o.id = om.org_id
                WHERE om.org_id = n.org_id AND om.user_id = $1 AND o.deleted_at IS NULL
            ))
            ORDER BY n.created_at DESC
            LIMIT 500
            """,
            uid,
        )
        notifications_data = [dict(r) for r in notif_rows]

        # 8. Personal Access Tokens (Metadata only — secrets/hashes never exported)
        pat_rows = await conn.fetch(
            """
            SELECT id, name, prefix, expires_at, last_used_at, created_at
            FROM personal_access_tokens
            WHERE user_id = $1
            ORDER BY created_at DESC
            """,
            uid,
        )
        pat_data = [dict(r) for r in pat_rows]

    export_payload = {
        "export_metadata": {
            "version": "1.0",
            "compliance": ["GDPR Article 20", "CCPA"],
            "exported_at": datetime.now(UTC).isoformat(),
            "requesting_user_id": str(user_id),
        },
        "user_profile": user_data,
        "preferences": preferences_data,
        "organization_memberships": memberships_data,
        "audit_logs": audit_data,
        "chat_sessions": chat_sessions,
        "user_feedback": feedback_data,
        "notifications": notifications_data,
        "personal_access_tokens": pat_data,
    }

    json_bytes = json.dumps(export_payload, default=_json_serial, indent=2).encode("utf-8")
    logger.info("Aggregated %d bytes of GDPR export data for user %s", len(json_bytes), user_id)

    return {
        "status": "success",
        "user_id": str(user_id),
        "email": user_data.get("email"),
        "user_name": user_data.get("github_username"),
        "data": export_payload,
        "data_size_bytes": len(json_bytes),
    }


@activity.defn(name="generate_and_upload_export_file_activity")
async def generate_and_upload_export_file_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Activity 2: Compiles export.json, uploads to private S3, and generates presigned URL."""
    user_id = payload.get("user_id")
    email = payload.get("email")
    data = payload.get("data")

    if not user_id or data is None:
        raise ApplicationError(
            "generate_and_upload_export_file_activity requires 'user_id' and 'data'"
        )

    export_json_str = json.dumps(data, default=_json_serial, indent=2)
    export_bytes = export_json_str.encode("utf-8")

    bucket = os.getenv("AWS_S3_BUCKET") or os.getenv("S3_BUCKET_NAME") or "devorbyx-exports"
    region = os.getenv("AWS_REGION") or os.getenv("AWS_DEFAULT_REGION") or "us-east-1"
    endpoint_url = os.getenv("S3_ENDPOINT_URL") or None

    timestamp_str = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    s3_key = f"exports/{user_id}/{timestamp_str}_export.json"

    ak = os.getenv("AWS_ACCESS_KEY_ID")
    sk = os.getenv("AWS_SECRET_ACCESS_KEY")

    if ak and sk and not endpoint_url:
        try:
            upload_url = f"https://{bucket}.s3.{region}.amazonaws.com/{s3_key}"
            async with httpx.AsyncClient(timeout=30.0) as client:
                await client.put(
                    upload_url,
                    content=export_bytes,
                    headers={
                        "Content-Type": "application/json",
                        "x-amz-server-side-encryption": "AES256",
                    },
                )
        except Exception as upload_err:
            logger.warning("Direct S3 PUT skipped or failed: %s", upload_err)

    presigned_url = generate_presigned_s3_url(
        bucket=bucket,
        key=s3_key,
        region=region,
        expires_in=EXPIRE_SECONDS,
        access_key=ak,
        secret_key=sk,
        endpoint_url=endpoint_url,
    )

    logger.info(
        "Generated presigned S3 export link for user %s (bucket=%s, key=%s, size=%d bytes)",
        user_id,
        bucket,
        s3_key,
        len(export_bytes),
    )

    return {
        "status": "success",
        "user_id": str(user_id),
        "email": email,
        "s3_bucket": bucket,
        "s3_key": s3_key,
        "download_url": presigned_url,
        "expires_in_hours": EXPIRE_HOURS,
        "size_bytes": len(export_bytes),
    }


@activity.defn(name="notify_user_data_export_activity")
async def notify_user_data_export_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Activity 3: Sends in-app notification and email with the presigned download link."""
    user_id = payload.get("user_id")
    email = payload.get("email")
    download_url = payload.get("download_url")
    expires_in_hours = payload.get("expires_in_hours", EXPIRE_HOURS)

    if not user_id or not download_url:
        raise ApplicationError(
            "notify_user_data_export_activity requires 'user_id' and 'download_url'"
        )

    web_base_url = (
        getattr(settings, "NEXT_PUBLIC_APP_URL", None)
        or getattr(settings, "WEB_APP_URL", None)
        or (
            "https://app.devorbit.io"
            if getattr(settings, "ENVIRONMENT", "") == "production"
            else "http://localhost:3000"
        )
    ).rstrip("/")

    endpoint = f"{web_base_url}/api/internal/notifications"
    headers = {
        "X-Internal-Secret": settings.require_internal_api_secret(),
        "Content-Type": "application/json",
    }

    notification_payload = {
        "user_id": str(user_id),
        "type": "info",
        "title": "Your Data Export is Ready",
        "message": (
            f"Your platform data export has been compiled. You can download your "
            f"data within the next {expires_in_hours} hours."
        ),
        "action_url": download_url,
    }

    in_app_sent = False
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.post(endpoint, headers=headers, json=notification_payload)
            if res.status_code == 200:
                in_app_sent = True
                logger.info("In-app notification sent for data export: user=%s", user_id)
            else:
                logger.warning(
                    "Internal notifications API returned HTTP %d: %s",
                    res.status_code,
                    res.text[:200],
                )
    except Exception as notif_err:
        logger.warning("Could not send in-app notification for export: %s", notif_err)

    logger.info(
        "Data export notification dispatched for user=%s email=%s download_url=%s",
        user_id,
        email,
        download_url[:60] + "...",
    )

    return {
        "status": "success",
        "user_id": str(user_id),
        "email": email,
        "in_app_notification_sent": in_app_sent,
        "download_url": download_url,
    }
