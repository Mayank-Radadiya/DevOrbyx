"""Temporal activity for Email Gate A approval notifications via Resend (Task 178).

Dispatches run context (plan summary, cost estimate, run ID) to the Next.js
internal email endpoint, which generates signed single-use magic links and sends
transactional emails via Resend to repository Maintainers and Owners.
Plaintext tokens never cross Temporal history.
"""

import logging
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings

logger = logging.getLogger("devorbyx.activities.email_activities")


@activity.defn(name="send_email_gate_notification_activity")
async def send_email_gate_notification_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Dispatch Gate A approval magic-link emails via Next.js internal API.

    Args:
        payload: Dict containing run_id/runId, org_id/orgId, title,
            planSummary/plan_summary, estimatedCost/estimated_cost,
            estimatedFiles/estimated_files, estimatedLines/estimated_lines.

    Returns:
        Dict with status sent|skipped and recipientCount. Missing maintainer emails
        returns skipped (never raises). Rate limits (429) or 5xx raise retryable
        ApplicationError so Temporal exponential backoff redelivers.
    """
    web_base_url = (
        getattr(settings, "NEXT_PUBLIC_APP_URL", None)
        or getattr(settings, "WEB_APP_URL", None)
        or (
            "https://app.devorbit.io"
            if getattr(settings, "ENVIRONMENT", "") == "production"
            else "http://localhost:3000"
        )
    ).rstrip("/")
    endpoint = f"{web_base_url}/api/internal/email/approval"
    headers = {
        "X-Internal-Secret": settings.require_internal_api_secret(),
        "Content-Type": "application/json",
    }

    req_payload = {
        "orgId": str(payload.get("org_id") or payload.get("orgId") or ""),
        "runId": str(payload.get("run_id") or payload.get("runId") or ""),
        "title": str(payload.get("title") or "DevOrbit AI Run"),
        "planSummary": str(payload.get("planSummary") or payload.get("plan_summary") or ""),
        "estimatedCost": payload.get("estimatedCost") or payload.get("estimated_cost") or 0.05,
        "estimatedFiles": int(payload.get("estimatedFiles") or payload.get("estimated_files") or 0),
        "estimatedLines": int(payload.get("estimatedLines") or payload.get("estimated_lines") or 0),
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            res = await client.post(endpoint, headers=headers, json=req_payload)
    except Exception as exc:
        logger.warning(
            "Email dispatch network failure for run %s: %s",
            req_payload["runId"],
            exc,
        )
        raise ApplicationError(f"Network error calling Email dispatch API: {exc}") from exc

    if res.status_code == 429:
        raise ApplicationError("Email dispatch rate limited (429), retrying")
    if res.status_code >= 500:
        raise ApplicationError(f"Email dispatch API HTTP {res.status_code}, retrying")

    if res.status_code != 200:
        try:
            body = res.json()
        except Exception:
            body = {}
        if isinstance(body, dict) and body.get("status") == "skipped":
            return {"status": "skipped", "reason": body.get("reason", "skipped")}
        logger.warning(
            "Email dispatch API HTTP %d for run %s: %s",
            res.status_code,
            req_payload["runId"],
            res.text[:300],
        )
        return {"status": "skipped", "reason": f"http_{res.status_code}"}

    try:
        data = res.json()
    except Exception:
        data = {}

    if isinstance(data, dict) and data.get("status") == "skipped":
        return {"status": "skipped", "reason": data.get("reason", "skipped")}

    return {
        "status": data.get("status", "sent") if isinstance(data, dict) else "sent",
        "recipientCount": data.get("recipientCount", 0) if isinstance(data, dict) else 0,
    }


# Alias for backward or alternative activity naming
send_approval_email_activity = send_email_gate_notification_activity
