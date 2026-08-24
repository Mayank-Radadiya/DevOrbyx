import logging
import uuid
from dataclasses import dataclass
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.database import get_db_pool
from app.core.encryption import decrypt

logger = logging.getLogger("devorbyx.activities.audit_streaming")


@dataclass
class StreamAuditLogActivityInput:
    destination_id: str
    org_id: str
    log_id: str
    action: str
    target_type: str
    target_id: str | None = None
    actor_id: str | None = None
    metadata: dict[str, Any] | None = None
    created_at: str | None = None


def format_siem_payload(
    provider: str,
    token: str,
    org_id: str,
    log_id: str,
    action: str,
    target_type: str,
    target_id: str | None,
    actor_id: str | None,
    metadata: dict[str, Any] | None,
    created_at: str | None,
) -> tuple[dict[str, str], dict[str, Any]]:
    """Formats the HTTP headers and body JSON payload based on the SIEM provider."""
    normalized_provider = (provider or "custom_webhook").lower().strip()
    raw_meta = metadata or {}

    if normalized_provider == "datadog":
        headers = {
            "DD-API-KEY": token,
            "Content-Type": "application/json",
            "User-Agent": "DevOrbit-SIEM-Forwarder/1.0",
        }
        body = {
            "ddsource": "devorbit",
            "ddtags": f"org_id:{org_id},action:{action},target_type:{target_type}",
            "hostname": "devorbit.io",
            "service": "devorbit-audit-logs",
            "message": f"DevOrbit Audit: {action} on {target_type}",
            "audit_log": {
                "id": log_id,
                "org_id": org_id,
                "actor_id": actor_id,
                "action": action,
                "target_type": target_type,
                "target_id": target_id,
                "metadata": raw_meta,
                "created_at": created_at,
            },
        }
        return headers, body

    elif normalized_provider == "splunk":
        headers = {
            "Authorization": f"Splunk {token}",
            "Content-Type": "application/json",
            "User-Agent": "DevOrbit-SIEM-Forwarder/1.0",
        }
        body = {
            "host": "devorbit.io",
            "source": "devorbit:audit",
            "sourcetype": "_json",
            "event": {
                "id": log_id,
                "org_id": org_id,
                "actor_id": actor_id,
                "action": action,
                "target_type": target_type,
                "target_id": target_id,
                "metadata": raw_meta,
                "created_at": created_at,
            },
        }
        return headers, body

    else:
        # Default: custom_webhook
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": "DevOrbit-SIEM-Forwarder/1.0",
        }
        body = {
            "id": log_id,
            "event": "audit_log.created",
            "org_id": org_id,
            "actor_id": actor_id,
            "action": action,
            "target_type": target_type,
            "target_id": target_id,
            "metadata": raw_meta,
            "created_at": created_at,
        }
        return headers, body


@activity.defn(name="stream_audit_log_activity")
async def stream_audit_log_activity(
    input_data: StreamAuditLogActivityInput | dict[str, Any],
) -> dict[str, Any]:
    """Decrypts SIEM credentials and executes a POST request to forward the audit log.

    Raises non-retryable ApplicationError on 401/403 (unauthorized/invalid token).
    Raises retryable ApplicationError on network timeouts or 5xx server errors.
    """
    if isinstance(input_data, dict):
        dest_id = input_data.get("destination_id", "")
        org_id = input_data.get("org_id", "")
        log_id = input_data.get("log_id", "")
        action = input_data.get("action", "")
        target_type = input_data.get("target_type", "")
        target_id = input_data.get("target_id")
        actor_id = input_data.get("actor_id")
        meta = input_data.get("metadata")
        created_at = input_data.get("created_at")
    else:
        dest_id = input_data.destination_id
        org_id = input_data.org_id
        log_id = input_data.log_id
        action = input_data.action
        target_type = input_data.target_type
        target_id = input_data.target_id
        actor_id = input_data.actor_id
        meta = input_data.metadata
        created_at = input_data.created_at

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        dest_uuid = (
            uuid.UUID(dest_id) if isinstance(dest_id, str) and len(dest_id) == 36 else dest_id
        )
        row = await conn.fetchrow(
            "SELECT id, org_id, provider, endpoint_url, auth_token, is_active "
            "FROM audit_destinations WHERE id = $1",
            dest_uuid,
        )

    if not row:
        logger.warning("Audit destination %s not found. Skipping delivery.", dest_id)
        return {"status": "skipped", "reason": "not_found"}

    if not row["is_active"]:
        logger.info("Audit destination %s is inactive. Skipping delivery.", dest_id)
        return {"status": "skipped", "reason": "inactive"}

    provider = row["provider"]
    endpoint_url = row["endpoint_url"]
    encrypted_token = row["auth_token"]

    try:
        raw_token = decrypt(encrypted_token)
    except Exception as exc:
        logger.error("Failed to decrypt auth token for destination %s: %s", dest_id, exc)
        raise ApplicationError(
            f"Failed to decrypt SIEM auth token: {exc}",
            non_retryable=True,
        ) from exc

    headers, body = format_siem_payload(
        provider=provider,
        token=raw_token,
        org_id=org_id,
        log_id=log_id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        actor_id=actor_id,
        metadata=meta,
        created_at=created_at,
    )

    logger.info(
        "Streaming audit log %s to %s destination %s at %s",
        log_id,
        provider,
        dest_id,
        endpoint_url,
    )

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.post(endpoint_url, json=body, headers=headers)

            if response.status_code in (401, 403):
                logger.warning(
                    "SIEM destination %s returned auth error %d. "
                    "Triggering non-retryable deactivation.",
                    dest_id,
                    response.status_code,
                )
                raise ApplicationError(
                    f"SIEM endpoint authentication failed (HTTP {response.status_code})",
                    non_retryable=True,
                )

            if response.status_code >= 400:
                logger.warning(
                    "SIEM destination %s returned error %d: %s",
                    dest_id,
                    response.status_code,
                    response.text[:200],
                )
                raise ApplicationError(
                    f"SIEM endpoint error (HTTP {response.status_code})",
                    non_retryable=False,
                )

            return {
                "status": "delivered",
                "destination_id": dest_id,
                "status_code": response.status_code,
            }

    except ApplicationError:
        raise
    except httpx.TimeoutException as tex:
        logger.warning("Timeout delivering audit log to SIEM endpoint %s: %s", endpoint_url, tex)
        raise ApplicationError(f"HTTP request timed out: {tex}", non_retryable=False) from tex
    except Exception as err:
        logger.warning("Error delivering audit log to SIEM endpoint %s: %s", endpoint_url, err)
        raise ApplicationError(f"HTTP transport failure: {err}", non_retryable=False) from err


@activity.defn(name="deactivate_audit_destination_activity")
async def deactivate_audit_destination_activity(
    input_data: dict[str, Any],
) -> dict[str, Any]:
    """Deactivates an audit destination in the database after unrecoverable failure."""
    destination_id = input_data.get("destination_id", "")
    reason = input_data.get("reason", "Persistent delivery failure")

    logger.warning(
        "Deactivating audit destination %s due to persistent failure: %s",
        destination_id,
        reason,
    )

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        dest_uuid = (
            uuid.UUID(destination_id)
            if isinstance(destination_id, str) and len(destination_id) == 36
            else destination_id
        )
        await conn.execute(
            "UPDATE audit_destinations SET is_active = FALSE, updated_at = NOW() WHERE id = $1",
            dest_uuid,
        )

    return {"status": "deactivated", "destination_id": destination_id, "reason": reason}
