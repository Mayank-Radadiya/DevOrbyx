"""BYOK credential resolution for agent execution (Task 163).

Two layers:

- ``fetch_byok_credentials`` — in-worker helper that returns the plaintext
  tenant key. It runs inside the Temporal worker process (in-memory only)
  and its result must NEVER cross a Temporal activity/workflow boundary
  (history is persisted) or land in logs, events, or Sentry.
- ``fetch_byok_credentials_activity`` — Temporal activity returning only a
  routing decision (``configured``/``key_source``), safe for workflow
  history. The workflow uses it for telemetry/branching; the plaintext key
  is re-resolved in-memory by the execution activity.
"""

from __future__ import annotations

import logging
import uuid
from typing import Any

from temporalio import activity

from app.core.database import get_db_pool
from app.core.litellm import provider_from_model
from app.core.secrets import secrets_manager

logger = logging.getLogger(__name__)


async def fetch_byok_credentials(org_id: str | None, provider: str | None) -> str | None:
    """Return the plaintext BYOK key for ``(org_id, provider)``, or None.

    Honors the ``byok_keys`` table (active row required — a deactivated key
    falls back to platform billing) and reads key material from Vault at the
    stored ``vault_secret_path``. Never logs key material.
    """
    if not org_id or not provider:
        return None
    try:
        org_uuid = uuid.UUID(str(org_id))
    except (ValueError, AttributeError):
        return None
    try:
        pool = await get_db_pool()
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT vault_secret_path FROM byok_keys"
                " WHERE org_id=$1::uuid AND provider::text=$2 AND is_active"
                " ORDER BY updated_at DESC LIMIT 1",
                org_uuid,
                provider,
            )
        if not row or not row["vault_secret_path"]:
            return None
        data = await secrets_manager.get_secret_dict(str(row["vault_secret_path"]))
        if not data.get("api_key"):
            # Fall back to the conventional Vault path (Task 112 layout).
            data = await secrets_manager.get_byok_key(str(org_id), provider)
        key = data.get("api_key")
        if key:
            logger.info("BYOK key resolved for org=%s provider=%s", org_id, provider)
            return str(key)
        logger.info("BYOK Vault path empty for org=%s provider=%s", org_id, provider)
        return None
    except Exception:  # noqa: BLE001 — BYOK lookup must degrade to platform billing
        logger.warning("BYOK lookup failed for org=%s provider=%s", org_id, provider)
        return None


async def resolve_execution_byok(
    org_id: str | None, model_name: str
) -> tuple[str | None, str | None]:
    """Resolve ``(provider, api_key)`` for a model; ``(None, None)`` = platform billing.

    Provider mismatch (e.g. OpenAI key configured, model needs Anthropic)
    yields no key so the caller falls back to Path A (DevOrbit billing).
    """
    provider = provider_from_model(model_name)
    if not provider:
        return None, None
    key = await fetch_byok_credentials(org_id, provider)
    if not key:
        return provider, None
    return provider, key


@activity.defn(name="fetch_byok_credentials_activity")
async def fetch_byok_credentials_activity(org_id: str, provider: str) -> dict[str, Any]:
    """Temporal activity: BYOK routing decision WITHOUT key material.

    Safe to persist in workflow history. Returns
    ``{"provider": ..., "configured": bool, "key_source": "byok"|"platform_default"}``.
    """
    key = await fetch_byok_credentials(org_id, provider)
    source = "byok" if key else "platform_default"
    logger.info("BYOK routing decision org=%s provider=%s key_source=%s", org_id, provider, source)
    return {"provider": provider, "configured": bool(key), "key_source": source}
