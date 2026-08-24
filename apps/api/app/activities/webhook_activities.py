import hashlib
import hmac
import ipaddress
import json
import logging
import re
import urllib.parse
import uuid
from dataclasses import dataclass
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.database import get_db_pool

logger = logging.getLogger("devorbyx.activities.webhooks")

BLOCKED_HOSTNAMES = {
    "localhost",
    "localhost.localdomain",
    "ip6-localhost",
    "ip6-loopback",
    "metadata",
    "metadata.google.internal",
}

BLOCKED_IPV4_NETWORKS = [
    ipaddress.ip_network("127.0.0.0/8"),  # Loopback
    ipaddress.ip_network("10.0.0.0/8"),  # RFC 1918 private
    ipaddress.ip_network("172.16.0.0/12"),  # RFC 1918 private
    ipaddress.ip_network("192.168.0.0/16"),  # RFC 1918 private
    ipaddress.ip_network("169.254.0.0/16"),  # Link-local / Cloud Metadata (AWS/GCP)
    ipaddress.ip_network("0.0.0.0/8"),  # This network
    ipaddress.ip_network("100.64.0.0/10"),  # Carrier-grade NAT
    ipaddress.ip_network("192.0.0.0/24"),  # IETF Protocol Assignments
]

BLOCKED_IPV6_NETWORKS = [
    ipaddress.ip_network("::1/128"),  # Loopback
    ipaddress.ip_network("::/128"),  # Unspecified
    ipaddress.ip_network("fc00::/7"),  # Unique local
    ipaddress.ip_network("fe80::/10"),  # Link-local
]


def is_allowed_webhook_url(raw_url: str) -> bool:
    """Validates whether a webhook URL is safe against SSRF attacks.

    Rules:
    - Must be a valid absolute http(s) URL.
    - Hostname must not be a loopback, local, internal, or cloud metadata address.
    - IP addresses must not fall within RFC 1918, link-local, or private subnets.
    """
    if not raw_url or not isinstance(raw_url, str):
        return False

    try:
        parsed = urllib.parse.urlparse(raw_url.strip())
    except Exception:
        return False

    if parsed.scheme not in ("http", "https"):
        return False

    hostname = (parsed.hostname or "").lower().strip()
    if not hostname:
        return False

    # Strip IPv6 literal brackets: [::1] -> ::1
    if hostname.startswith("[") and hostname.endswith("]"):
        hostname = hostname[1:-1]

    if hostname in BLOCKED_HOSTNAMES:
        return False

    if (
        hostname.endswith(".localhost")
        or hostname.endswith(".local")
        or hostname.endswith(".internal")
    ):
        return False

    # Check if hostname is an IP address
    try:
        ip_obj = ipaddress.ip_address(hostname)
        if isinstance(ip_obj, ipaddress.IPv4Address):
            for net in BLOCKED_IPV4_NETWORKS:
                if ip_obj in net:
                    return False
        elif isinstance(ip_obj, ipaddress.IPv6Address):
            for net in BLOCKED_IPV6_NETWORKS:
                if ip_obj in net:
                    return False
    except ValueError:
        # Not a raw IP literal; check standard private patterns
        pass

    # Extra regex guard against encoded IPv4 octets
    if (
        re.match(r"^127\.", hostname)
        or re.match(r"^10\.", hostname)
        or re.match(r"^169\.254\.", hostname)
        or re.match(r"^192\.168\.", hostname)
    ):
        return False

    return True


def compute_hmac_sha256(secret: str, payload_str: str) -> str:
    """Computes the HMAC-SHA256 hex digest for a given secret and serialized payload."""
    secret_bytes = secret.encode("utf-8")
    payload_bytes = payload_str.encode("utf-8")
    return hmac.new(secret_bytes, payload_bytes, hashlib.sha256).hexdigest()


@dataclass
class SignWebhookPayloadInput:
    secret: str
    payload: Any
    event_type: str | None = None


@activity.defn(name="sign_webhook_payload_activity")
async def sign_webhook_payload_activity(
    input_data: SignWebhookPayloadInput | dict[str, Any],
) -> dict[str, Any]:
    """Activity 1: Computes the HMAC SHA-256 signature of the webhook payload."""
    if isinstance(input_data, dict):
        secret = input_data.get("secret", "")
        raw_payload = input_data.get("payload", {})
        event_type = input_data.get("event_type")
    else:
        secret = input_data.secret
        raw_payload = input_data.payload
        event_type = input_data.event_type

    if isinstance(raw_payload, str):
        payload_body = raw_payload
    else:
        # Canonical JSON serialization
        payload_body = json.dumps(raw_payload, separators=(",", ":"), sort_keys=True)

    sig = compute_hmac_sha256(secret, payload_body)
    header_val = f"sha256={sig}"

    logger.debug("Computed webhook HMAC signature: %s for event %s", sig, event_type)
    return {
        "signature": sig,
        "header_signature": header_val,
        "payload_body": payload_body,
    }


@dataclass
class DeliverWebhookActivityInput:
    endpoint_url: str
    event_type: str
    signature: str
    payload_body: str | dict[str, Any]
    headers: dict[str, str] | None = None


@activity.defn(name="deliver_webhook_activity")
async def deliver_webhook_activity(
    input_data: DeliverWebhookActivityInput | dict[str, Any],
) -> dict[str, Any]:
    """Activity 2: Delivers the signed payload via HTTP POST with strict SSRF validation."""
    if isinstance(input_data, dict):
        endpoint_url = input_data.get("endpoint_url", "")
        event_type = input_data.get("event_type", "")
        signature = input_data.get("signature", "")
        payload_body = input_data.get("payload_body", "")
        extra_headers = input_data.get("headers") or {}
    else:
        endpoint_url = input_data.endpoint_url
        event_type = input_data.event_type
        signature = input_data.signature
        payload_body = input_data.payload_body
        extra_headers = input_data.headers or {}

    # SSRF Protection: strictly prevent requests to local/private network addresses
    if not is_allowed_webhook_url(endpoint_url):
        logger.warning("Blocked outbound webhook dispatch to disallowed URL: %s", endpoint_url)
        raise ApplicationError(
            f"SSRF Blocked: Disallowed webhook endpoint URL ({endpoint_url})",
            non_retryable=True,
        )

    # Normalize signature header value
    sig_header = signature if signature.startswith("sha256=") else f"sha256={signature}"

    headers = {
        "Content-Type": "application/json",
        "X-DevOrbit-Event": event_type,
        "X-DevOrbit-Signature": sig_header,
        "User-Agent": "DevOrbit-Webhook-Dispatcher/1.0",
        **extra_headers,
    }

    if isinstance(payload_body, dict):
        body_str = json.dumps(payload_body, separators=(",", ":"), sort_keys=True)
    else:
        body_str = str(payload_body)

    logger.info("Delivering webhook event '%s' to %s", event_type, endpoint_url)

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(
                endpoint_url,
                content=body_str.encode("utf-8"),
                headers=headers,
            )

            status_code = response.status_code
            response_text = response.text[:2000] if response.text else ""

            if 200 <= status_code < 300:
                logger.info(
                    "Webhook delivered successfully to %s (status %d)",
                    endpoint_url,
                    status_code,
                )
                return {
                    "success": True,
                    "status_code": status_code,
                    "response_body": response_text,
                }
            elif 400 <= status_code < 500:
                # 4xx client error on receiver: non-retryable
                logger.warning(
                    "Webhook endpoint %s returned client error status %d: %s",
                    endpoint_url,
                    status_code,
                    response_text[:200],
                )
                return {
                    "success": False,
                    "status_code": status_code,
                    "response_body": response_text,
                }
            else:
                # 5xx server error on receiver: raise retryable ApplicationError
                logger.warning(
                    "Webhook endpoint %s returned server error %d. Retrying.",
                    endpoint_url,
                    status_code,
                )
                raise ApplicationError(
                    f"Webhook endpoint returned server error HTTP {status_code}",
                    non_retryable=False,
                )

    except ApplicationError:
        raise
    except httpx.TimeoutException as tex:
        logger.warning("Webhook request to %s timed out after 10s: %s", endpoint_url, tex)
        raise ApplicationError(f"HTTP request timed out: {tex}", non_retryable=False) from tex
    except Exception as exc:
        logger.warning("Webhook request transport error for %s: %s", endpoint_url, exc)
        raise ApplicationError(f"HTTP transport failure: {exc}", non_retryable=False) from exc


@dataclass
class LogWebhookDeliveryInput:
    webhook_id: str
    event_type: str
    success: bool
    status_code: int | None = None
    response_body: str | None = None
    payload: Any | None = None


@activity.defn(name="log_webhook_delivery_activity")
async def log_webhook_delivery_activity(
    input_data: LogWebhookDeliveryInput | dict[str, Any],
) -> dict[str, Any]:
    """Activity 3: Persists delivery outcome to the webhook_deliveries table."""
    if isinstance(input_data, dict):
        webhook_id = input_data.get("webhook_id", "")
        event_type = input_data.get("event_type", "")
        success = bool(input_data.get("success", False))
        status_code = input_data.get("status_code")
        response_body = input_data.get("response_body")
        raw_payload = input_data.get("payload")
    else:
        webhook_id = input_data.webhook_id
        event_type = input_data.event_type
        success = input_data.success
        status_code = input_data.status_code
        response_body = input_data.response_body
        raw_payload = input_data.payload

    # Truncate response_body if necessary
    if response_body and len(response_body) > 2000:
        response_body = f"{response_body[:2000]}... [TRUNCATED]"

    pool = await get_db_pool()
    delivery_id = str(uuid.uuid4())

    if raw_payload is not None and not isinstance(raw_payload, str):
        payload_json = json.dumps(raw_payload)
    else:
        payload_json = raw_payload

    async with pool.acquire() as conn:
        wh_uuid = (
            uuid.UUID(webhook_id)
            if isinstance(webhook_id, str) and len(webhook_id) == 36
            else webhook_id
        )
        await conn.execute(
            """
            INSERT INTO webhook_deliveries (
                id, webhook_id, event_type, status_code, success, payload, response_body, created_at
            )
            VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, NOW())
            """,
            uuid.UUID(delivery_id),
            wh_uuid,
            event_type,
            status_code,
            success,
            payload_json,
            response_body,
        )

    logger.info(
        "Logged webhook delivery %s for webhook %s (success=%s, status=%s)",
        delivery_id,
        webhook_id,
        success,
        status_code,
    )
    return {"delivery_id": delivery_id, "success": success}


@dataclass
class CheckDeactivateInput:
    webhook_id: str
    org_id: str | None = None
    endpoint_url: str | None = None
    threshold: int = 10


@activity.defn(name="check_and_deactivate_webhook_activity")
async def check_and_deactivate_webhook_activity(
    input_data: CheckDeactivateInput | dict[str, Any],
) -> dict[str, Any]:
    """Activity 4: Checks for consecutive failures and deactivates endpoint if threshold reached."""
    if isinstance(input_data, dict):
        webhook_id = input_data.get("webhook_id", "")
        org_id = input_data.get("org_id")
        endpoint_url = input_data.get("endpoint_url", "")
        threshold = int(input_data.get("threshold", 10))
    else:
        webhook_id = input_data.webhook_id
        org_id = input_data.org_id
        endpoint_url = input_data.endpoint_url or ""
        threshold = input_data.threshold

    pool = await get_db_pool()
    wh_uuid = (
        uuid.UUID(webhook_id)
        if isinstance(webhook_id, str) and len(webhook_id) == 36
        else webhook_id
    )

    async with pool.acquire() as conn:
        # Check last N deliveries for this webhook
        rows = await conn.fetch(
            """
            SELECT success FROM webhook_deliveries
            WHERE webhook_id = $1
            ORDER BY created_at DESC
            LIMIT $2
            """,
            wh_uuid,
            threshold,
        )

        if len(rows) >= threshold and all(not r["success"] for r in rows):
            logger.warning(
                "Webhook %s reached %d consecutive failures. Deactivating.",
                webhook_id,
                len(rows),
            )
            # Deactivate webhook
            await conn.execute(
                "UPDATE webhooks SET is_active = FALSE WHERE id = $1",
                wh_uuid,
            )

            # Retrieve org_id if not supplied
            target_org_id = org_id
            if not target_org_id:
                wh_row = await conn.fetchrow(
                    "SELECT org_id, url FROM webhooks WHERE id = $1",
                    wh_uuid,
                )
                if wh_row:
                    target_org_id = str(wh_row["org_id"])
                    endpoint_url = endpoint_url or wh_row["url"]

            # Notify org members / owners
            if target_org_id:
                try:
                    org_uuid = (
                        uuid.UUID(target_org_id)
                        if isinstance(target_org_id, str) and len(target_org_id) == 36
                        else target_org_id
                    )
                    members = await conn.fetch(
                        """
                        SELECT user_id FROM org_memberships
                        WHERE org_id = $1 AND role IN ('owner', 'maintainer')
                        """,
                        org_uuid,
                    )
                    msg = (
                        f"Webhook {endpoint_url} has been automatically disabled after "
                        f"{threshold} consecutive delivery failures."
                    )
                    for member in members:
                        await conn.execute(
                            """
                            INSERT INTO notifications (
                                id, user_id, org_id, type, title, message,
                                action_url, is_read, created_at
                            )
                            VALUES ($1, $2, $3, 'warning', $4, $5, $6, FALSE, NOW())
                            """,
                            uuid.uuid4(),
                            member["user_id"],
                            org_uuid,
                            "Webhook Endpoint Deactivated",
                            msg,
                            "/dashboard/settings/webhooks",
                        )
                except Exception as notif_err:
                    logger.warning(
                        "Failed to send deactivation notification for webhook %s: %s",
                        webhook_id,
                        notif_err,
                    )

            return {"deactivated": True, "consecutive_failures": len(rows)}

    return {"deactivated": False, "consecutive_failures": len(rows) if "rows" in locals() else 0}
