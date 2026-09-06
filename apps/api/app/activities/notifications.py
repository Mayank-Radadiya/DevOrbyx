"""Temporal Activities for in-app user notifications (Task 77).

Trusted background workflows call these activities to push UI notifications
through the Next.js internal API (`POST /api/internal/notifications`).
"""

import logging
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid

logger = logging.getLogger("devorbyx.activities.notifications")


async def resolve_notification_recipient(org_id: str) -> str | None:
    """Falls back to resolving the organization owner's user_id from PostgreSQL."""
    try:
        pool = await get_db_pool()
        if pool is None:
            return None
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT user_id
                FROM org_memberships
                WHERE org_id = $1::uuid AND role = 'owner'
                LIMIT 1
                """,
                normalize_uuid(org_id),
            )
            return str(row["user_id"]) if row else None
    except Exception as db_err:
        logger.warning("Could not resolve notification recipient from DB: %s", db_err)
        return None


@activity.defn(name="get_maintainer_recipients_activity")
async def get_maintainer_recipients_activity(org_id: str) -> list[str]:
    """Task 81: user_ids of every Owner/Maintainer in the org (approval recipients)."""
    pool = await get_db_pool()
    if pool is None:
        return []
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT DISTINCT user_id
            FROM org_memberships
            WHERE org_id = $1::uuid AND role IN ('owner', 'maintainer')
            """,
            normalize_uuid(org_id),
        )
    return [str(r["user_id"]) for r in rows]


@activity.defn(name="send_in_app_notification_activity")
async def send_in_app_notification_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Sends an in-app notification to a user via the Next.js internal notifications API.

    Args:
        payload: Dict with keys:
            - user_id: Recipient user UUID (resolved from org owner if omitted).
            - org_id: Optional owning organization UUID.
            - type: One of 'success' | 'info' | 'warning' | 'error'.
            - title: Short notification title (max 255 chars).
            - message: Optional longer body text.
            - action_url: Optional relative/absolute URL for click-through.

    Returns:
        Dict with status and the created/deduplicated notification_id.
    """
    resolved_payload = dict(payload)
    user_id = resolved_payload.get("user_id")
    org_id = resolved_payload.get("org_id")

    if not user_id and org_id:
        user_id = await resolve_notification_recipient(str(org_id))
        if user_id:
            resolved_payload["user_id"] = user_id

    if not user_id:
        raise ApplicationError(
            "send_in_app_notification_activity requires a user_id "
            f"(payload keys: {sorted(resolved_payload.keys())})"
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
        "X-Internal-Secret": settings.INTERNAL_API_SECRET,
        "Content-Type": "application/json",
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.post(endpoint, headers=headers, json=resolved_payload)
        except Exception as exc:
            logger.error(
                "HTTP network failure calling internal notifications API at %s: %s",
                endpoint,
                exc,
            )
            raise ApplicationError(f"Network error calling notifications API: {exc}") from exc

    if res.status_code != 200:
        logger.error(
            "Internal notifications API returned HTTP %d for user=%s: %s",
            res.status_code,
            user_id,
            res.text[:300],
        )
        raise ApplicationError(
            f"Internal notifications API returned HTTP {res.status_code}: {res.text[:200]}"
        )

    result_data = res.json()
    logger.info(
        "In-app notification delivered for user=%s (title=%r, deduplicated=%s)",
        user_id,
        resolved_payload.get("title"),
        result_data.get("deduplicated"),
    )
    return {
        "status": "sent" if not result_data.get("deduplicated") else "deduplicated",
        "notification_id": result_data.get("notification_id"),
        "user_id": str(user_id),
    }


@activity.defn(name="dispatch_takeover_notification_activity")
async def dispatch_takeover_notification_activity(
    run_id: str,
    org_id: str,
    repo_id: str,
    user_id: str | None = None,
) -> dict[str, Any]:
    """Task 145: Aggregates progress summary from agent_event_logs and dispatches
    handoff notification to all organization Maintainers and Owners.
    """
    from app.services.notifications import build_github_diff_url, generate_takeover_summary

    pool = await get_db_pool()
    if pool is None:
        return {
            "notified_count": 0,
            "recipients": [],
            "summary": "No code changes were made prior to handoff",
            "action_url": "",
            "branch_name": "",
        }

    async with pool.acquire() as conn:
        run_row = await conn.fetchrow(
            """
            SELECT r.branch_name, r.status, r.plan,
                   repos.full_name, repos.default_branch
            FROM runs r
            JOIN repos ON repos.id = r.repo_id
            WHERE r.id = $1::uuid
            """,
            normalize_uuid(run_id),
        )
        if not run_row:
            logger.warning("Run %s not found for takeover notification", run_id)
            return {
                "notified_count": 0,
                "recipients": [],
                "summary": "No code changes were made prior to handoff",
                "action_url": "",
                "branch_name": "",
            }

        branch_name = run_row["branch_name"] or f"devorbit/run-{run_id[:8]}"
        default_branch = run_row["default_branch"] or "main"
        full_name = run_row["full_name"] or ""

        event_rows = await conn.fetch(
            """
            SELECT event_type, summary_text, timestamp
            FROM agent_event_logs
            WHERE run_id = $1::uuid
            ORDER BY timestamp ASC
            """,
            normalize_uuid(run_id),
        )
        events = [dict(r) for r in event_rows]

        member_rows = await conn.fetch(
            """
            SELECT DISTINCT user_id
            FROM org_memberships
            WHERE org_id = $1::uuid AND role IN ('owner', 'maintainer')
            """,
            normalize_uuid(org_id),
        )
        recipients = [str(r["user_id"]) for r in member_rows]

    summary = generate_takeover_summary(events)
    diff_url = build_github_diff_url(full_name, default_branch, branch_name)

    title = "Human Takeover Initiated"
    message = f"Human takeover initiated for branch {branch_name}.\n\n{summary}"

    notified: list[str] = []
    for recipient in recipients:
        try:
            await send_in_app_notification_activity(
                {
                    "user_id": recipient,
                    "org_id": org_id,
                    "type": "takeover",
                    "title": title,
                    "message": message,
                    "action_url": diff_url,
                }
            )
            notified.append(recipient)
        except Exception as exc:
            logger.warning("Failed to deliver takeover notification to %s: %s", recipient, exc)

    return {
        "notified_count": len(notified),
        "recipients": notified,
        "summary": summary,
        "action_url": diff_url,
        "branch_name": branch_name,
    }
