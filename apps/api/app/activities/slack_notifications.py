"""Temporal activity for Slack Gate A/B approval notifications (Task 165).

Thin proxy: builds no Block Kit here — POSTs run context to the Next.js
internal Slack dispatch endpoint, which owns blocks, token decrypt, and
chat.postMessage. Plaintext tokens never cross Temporal history.
"""

import logging
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings

logger = logging.getLogger("devorbyx.activities.slack_notifications")


@activity.defn(name="send_slack_gate_notification_activity")
async def send_slack_gate_notification_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Dispatch a Gate A/B / halted Slack message via Next.js internal API.

    Args:
        payload: run_id, org_id, kind (gate_a|gate_b|halted), plus display
            fields (title, planSummary, changedFiles, shortstat, prUrl, reason…).

    Returns:
        Dict with status sent|skipped. Missing Slack config returns skipped
        (never raises). Rate limits / 5xx raise retryable ApplicationError so
        Temporal exponential backoff redelivers.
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
    endpoint = f"{web_base_url}/api/internal/slack/dispatch"
    headers = {
        "X-Internal-Secret": settings.require_internal_api_secret(),
        "Content-Type": "application/json",
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            res = await client.post(endpoint, headers=headers, json=payload)
    except Exception as exc:
        logger.warning("Slack dispatch network failure for run %s: %s", payload.get("run_id"), exc)
        raise ApplicationError(f"Network error calling Slack dispatch API: {exc}") from exc

    if res.status_code == 429:
        raise ApplicationError("Slack dispatch rate limited (429), retrying")
    if res.status_code >= 500:
        raise ApplicationError(f"Slack dispatch API HTTP {res.status_code}, retrying")

    if res.status_code != 200:
        try:
            body = res.json()
        except Exception:  # noqa: BLE001
            body = {}
        # Graceful skip (e.g. validation) — must not crash the workflow.
        if isinstance(body, dict) and body.get("status") == "skipped":
            return {"status": "skipped", "reason": body.get("reason", "skipped")}
        logger.warning(
            "Slack dispatch API HTTP %d for run %s: %s",
            res.status_code,
            payload.get("run_id"),
            res.text[:300],
        )
        return {"status": "skipped", "reason": f"http_{res.status_code}"}

    try:
        data = res.json()
    except Exception:  # noqa: BLE001
        data = {}
    if isinstance(data, dict) and data.get("status") == "skipped":
        return {"status": "skipped", "reason": data.get("reason", "skipped")}
    return {"status": data.get("status", "sent") if isinstance(data, dict) else "sent"}
