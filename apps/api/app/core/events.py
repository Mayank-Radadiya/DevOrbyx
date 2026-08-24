"""Shared event emission: insert into agent_event_logs + best-effort Redis publish.

Payload shape is the exact DB row with snake_case keys (single source of truth
for SSE relay, replay API, and UI feed).
"""

import json
import logging
import uuid
from decimal import Decimal
from typing import Any

from app.core.redis_pool import get_redis

logger = logging.getLogger(__name__)

_ROW_SQL = """
    INSERT INTO agent_event_logs
        (run_id, org_id, repo_id, event_type, summary_text, actor_id, cost_delta)
    VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::uuid, $7::numeric)
    RETURNING id, run_id, org_id, repo_id, timestamp, event_type,
              summary_text, actor_id, cost_delta
"""

_RESOLVE_SCOPE_SQL = """
    SELECT r.repo_id AS repo_id, repo.org_id AS org_id
    FROM runs r JOIN repos repo ON repo.id = r.repo_id
    WHERE r.id = $1::uuid
"""


def _to_uuid(val: str | uuid.UUID | None) -> uuid.UUID | None:
    if val is None or val == "":
        return None
    return val if isinstance(val, uuid.UUID) else uuid.UUID(str(val))


def _row_payload(row: Any) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "run_id": str(row["run_id"]) if row["run_id"] else None,
        "org_id": str(row["org_id"]) if row["org_id"] else None,
        "repo_id": str(row["repo_id"]) if row["repo_id"] else None,
        "timestamp": row["timestamp"].isoformat(),
        "event_type": row["event_type"],
        "summary_text": row["summary_text"],
        "actor_id": str(row["actor_id"]) if row["actor_id"] else None,
        "cost_delta": float(row["cost_delta"]),
    }


async def emit_event(
    conn: Any,
    *,
    event_type: str,
    summary_text: str,
    actor_id: str | uuid.UUID | None = None,
    run_id: str | uuid.UUID | None = None,
    org_id: str | uuid.UUID | None = None,
    repo_id: str | uuid.UUID | None = None,
    cost_delta: Decimal | float = Decimal("0"),
) -> dict[str, Any]:
    """Insert one agent_event_logs row and publish it to Redis. Never raises."""
    try:
        run_uuid = _to_uuid(run_id)
        org_uuid = _to_uuid(org_id)
        repo_uuid = _to_uuid(repo_id)

        if run_uuid is not None and (org_uuid is None or repo_uuid is None):
            scope = await conn.fetchrow(_RESOLVE_SCOPE_SQL, run_uuid)
            if scope:
                repo_uuid = repo_uuid or scope["repo_id"]
                org_uuid = org_uuid or scope["org_id"]

        row = await conn.fetchrow(
            _ROW_SQL,
            run_uuid,
            org_uuid,
            repo_uuid,
            event_type,
            (summary_text or "")[:500],
            _to_uuid(actor_id),
            float(cost_delta),
        )
    except Exception as exc:  # noqa: BLE001 — observability must never kill a run
        logger.warning("emit_event insert failed (%s): %s", event_type, exc)
        return {}

    try:
        payload = _row_payload(row)
    except Exception as exc:  # noqa: BLE001
        logger.warning("emit_event payload build failed (%s): %s", event_type, exc)
        return {}

    if payload["run_id"]:
        try:
            await get_redis().publish(f"run:{payload['run_id']}:events", json.dumps(payload))
        except Exception as exc:  # noqa: BLE001
            logger.warning("emit_event publish failed for %s: %s", payload["id"], exc)

    return payload
