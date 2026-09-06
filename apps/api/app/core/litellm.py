"""Shared LiteLLM proxy JSON-call helper.

Single implementation of the chat/completions JSON-mode call with
exponential backoff, replacing the per-service copy-pasted retry blocks
(epic-8 appendix finding #2). Extension points kept for later phases:

- metadata (org_id/repo_id/run_id/extra_metadata) — cost attribution (P1)
- api_key_override — BYOK routing (P6)
- model resolution chain — model selection (P7, wired in that phase)
"""

import asyncio
import json
import logging
import random
import time
import uuid
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel

from app.core.config import settings
from app.core.database import get_db_pool
from app.core.secrets import secrets_manager

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

INITIAL_BACKOFF = 1.0
MAX_BACKOFF = 15.0
REQUEST_TIMEOUT = 120.0

RETRYABLE_STATUS = {500, 502, 503, 504}


def _strip_json_fences(raw: str) -> str:
    clean = raw.strip()
    if clean.startswith("```json"):
        clean = clean[7:]
    elif clean.startswith("```"):
        clean = clean[3:]
    if clean.endswith("```"):
        clean = clean[:-3]
    return clean.strip()


def provider_from_model(model_name: str) -> str | None:
    """Map a LiteLLM model id to its BYOK provider (Task 114)."""
    if model_name.startswith("anthropic/"):
        return "anthropic"
    if model_name.startswith(("openai/", "gpt-", "o1", "o3", "text-embedding")):
        return "openai"
    return None


async def resolve_byok_api_key(
    org_id: str | None, model_name: str, override: str | None
) -> str | None:
    """BYOK routing (Task 112-114): tenant key wins over the platform key."""
    if override or not org_id:
        return override
    provider = provider_from_model(model_name)
    if not provider:
        return None
    data = await secrets_manager.get_byok_key(org_id, provider)
    key = data.get("api_key")
    return str(key) if key else None


async def resolve_org_virtual_key(org_id: str | None) -> str | None:
    """Task 161: decrypt the org's LiteLLM virtual key (provisioned by web on upgrade)."""
    if not org_id:
        return None
    try:
        pool = await get_db_pool()
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT litellm_key_encrypted FROM orgs WHERE id=$1::uuid",
                uuid.UUID(org_id),
            )
        enc = row["litellm_key_encrypted"] if row else None
        if not enc:
            return None
        from app.core.encryption import decrypt as _decrypt

        return _decrypt(str(enc)) or None
    except Exception:  # noqa: BLE001 — key lookup must never kill a call
        logger.warning("org virtual-key lookup failed for org %s", org_id)
        return None


async def byok_request_fields(
    org_id: str | None,
    model_name: str,
    override: str | None = None,
) -> tuple[str | None, dict[str, str], str]:
    """Resolve BYOK routing fields for a LiteLLM proxy request (Task 114).

    Returns ``(bearer_token, extra_body, key_source)``. The tenant key travels
    in the JSON body as ``api_key`` (clientside credentials — the proxy is
    configured with configurable_clientside_auth_params) while the Bearer
    token stays the platform key, keeping proxy auth and cost hooks uniform.
    Log ``key_source``, never the key itself.

    Task 161: when no BYOK override exists, the org's provisioned LiteLLM
    virtual key becomes the Bearer token so LiteLLM enforces per-org
    max_budget natively (key_alias=org_id).
    """
    byok = await resolve_byok_api_key(org_id, model_name, override)
    if byok:
        return settings.LITELLM_MASTER_KEY, {"api_key": byok}, "byok"
    virtual = await resolve_org_virtual_key(org_id)
    if virtual:
        return virtual, {}, "org_virtual_key"
    return settings.LITELLM_MASTER_KEY, {}, "platform_default"


# Task 115-117: repo-default model resolution with a small in-process cache.
_MODEL_CACHE: dict[str, tuple[float, str | None]] = {}
_MODEL_CACHE_TTL = 60.0


async def get_repo_default_model(repo_id: str | None) -> str | None:
    """Default model for a repo from model_configs (60s in-process cache)."""
    if not repo_id:
        return None
    cached = _MODEL_CACHE.get(repo_id)
    if cached and time.monotonic() - cached[0] < _MODEL_CACHE_TTL:
        return cached[1]
    model: str | None = None
    try:
        pool = await get_db_pool()
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT model_name FROM model_configs"
                " WHERE repo_id=$1::uuid AND is_default"
                " ORDER BY updated_at DESC LIMIT 1",
                uuid.UUID(repo_id),
            )
            if row:
                model = str(row["model_name"])
    except Exception as exc:  # noqa: BLE001 — config lookup must never kill a call
        logger.warning("model_configs lookup failed for repo %s: %s", repo_id, exc)
    _MODEL_CACHE[repo_id] = (time.monotonic(), model)
    return model


async def resolve_run_model(
    org_id: str | None,
    repo_id: str | None,
    explicit: str | None = None,
    workspace_path: str | Any | None = None,
) -> str:
    """Resolution chain (Task 117/140):
    explicit > .devorbit.yml model > model_configs repo default > settings.RUN_PLAN_MODEL."""
    if explicit:
        return explicit

    # 1. Attempt to read model selection from live .devorbit.yml
    if workspace_path:
        from pathlib import Path

        from app.utils.config_parser import DevOrbitConfigError, parse_devorbit_config

        wpath = Path(workspace_path).resolve()
        if (
            wpath.exists()
            and wpath.is_dir()
            and ((wpath / ".devorbit.yml").is_file() or (wpath / ".devorbit.yaml").is_file())
        ):
            try:
                config = parse_devorbit_config(wpath)
                if config.model and config.model.name:
                    return config.model.name
            except DevOrbitConfigError as err:
                logger.warning(
                    "Malformed .devorbit.yml when resolving model in %s: %s",
                    wpath,
                    err,
                )
            except Exception as exc:
                logger.warning(
                    "Error reading .devorbit.yml when resolving model in %s: %s",
                    wpath,
                    exc,
                )

    # 2. Fallback to cached default model in database
    db_model = await get_repo_default_model(repo_id)
    if db_model:
        return db_model

    # 3. Fallback to settings / global default
    return getattr(settings, "RUN_PLAN_MODEL", None) or "gpt-4o-mini"


async def call_litellm_json[T: BaseModel](
    prompt: str,
    schema: type[T],
    fallback: T | Any,
    *,
    model: str | None = None,
    system: str | None = None,
    temperature: float = 0.2,
    org_id: str | None = None,
    repo_id: str | None = None,
    run_id: str | None = None,
    extra_metadata: dict[str, Any] | None = None,
    api_key_override: str | None = None,
    enforce_budget: bool = True,
    max_retries: int = 3,
    client: httpx.AsyncClient | None = None,
) -> tuple[T | Any, dict[str, Any]]:
    """Call LiteLLM chat/completions expecting strict JSON matching ``schema``.

    Returns ``(validated_result, meta)`` on success; ``(fallback, meta)``
    after retries are exhausted (never raises into the caller).
    """
    base_url = (settings.LITELLM_PROXY_URL or "http://localhost:4000").rstrip("/")
    endpoint = f"{base_url}/chat/completions"
    resolved_model = model or settings.RUN_PLAN_MODEL
    auth_token, byok_body, key_source = await byok_request_fields(
        org_id, resolved_model, api_key_override
    )
    logger.info("LiteLLM call key_source=%s model=%s", key_source, resolved_model)
    headers = {"Content-Type": "application/json"}
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"

    metadata: dict[str, Any] = {}
    if org_id:
        metadata["org_id"] = org_id
    if repo_id:
        metadata["repo_id"] = repo_id
    if run_id:
        metadata["run_id"] = run_id
    if extra_metadata:
        metadata.update(extra_metadata)

    payload: dict[str, Any] = {
        "model": resolved_model,
        "temperature": temperature,
        "messages": [
            *([{"role": "system", "content": system}] if system else []),
            {"role": "user", "content": prompt},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": schema.__name__,
                "schema": schema.model_json_schema(),
                "strict": True,
            },
        },
        **({"metadata": metadata} if metadata else {}),
    }
    payload.update(byok_body)

    should_close_client = False
    if client is None:
        client = httpx.AsyncClient(timeout=REQUEST_TIMEOUT)
        should_close_client = True

    attempts = 0
    try:
        for attempt in range(max_retries + 1):
            attempts = attempt + 1
            try:
                response = await client.post(endpoint, json=payload, headers=headers)

                # /v1-prefixed endpoint fallback on 404
                if response.status_code == 404 and not endpoint.endswith("/v1/chat/completions"):
                    endpoint = f"{base_url}/v1/chat/completions"
                    response = await client.post(endpoint, json=payload, headers=headers)

                # json_schema rejected → downgrade to json_object mode
                is_schema = payload.get("response_format", {}).get("type") == "json_schema"
                if response.status_code == 400 and is_schema:
                    logger.debug("LiteLLM json_schema rejected (400); downgrading to json_object")
                    payload["response_format"] = {"type": "json_object"}
                    response = await client.post(endpoint, json=payload, headers=headers)

                if response.status_code == 200:
                    data = response.json()
                    raw_content = (
                        (data.get("choices") or [{}])[0].get("message", {}).get("content", "")
                    )
                    parsed = (
                        raw_content
                        if isinstance(raw_content, dict)
                        else json.loads(_strip_json_fences(raw_content or ""))
                    )
                    result = schema.model_validate(parsed)
                    return result, {
                        "model": data.get("model", resolved_model),
                        "usage": data.get("usage"),
                        "attempts": attempts,
                        "fallback": False,
                    }

                if response.status_code == 429:
                    # Task 161: LiteLLM native virtual-key budget rejections
                    # arrive as 429 "Budget has been exceeded" — not retryable.
                    if "budget" in response.text.lower():
                        logger.error("LiteLLM budget exceeded HTTP 429: %s", response.text[:300])
                        break
                    retry_after = response.headers.get("Retry-After")
                    if retry_after and retry_after.replace(".", "", 1).isdigit():
                        delay = float(retry_after)
                    else:
                        delay = min(MAX_BACKOFF, INITIAL_BACKOFF * (2**attempt))
                    delay += random.uniform(0.0, 0.1 * delay)
                elif response.status_code in RETRYABLE_STATUS:
                    delay = min(MAX_BACKOFF, INITIAL_BACKOFF * (2**attempt))
                    delay += random.uniform(0.0, 0.1 * delay)
                else:
                    # Non-retryable client error (e.g. budget exceeded upstream)
                    logger.error(
                        "LiteLLM call failed HTTP %d: %s", response.status_code, response.text[:300]
                    )
                    break

                if attempt < max_retries:
                    logger.warning(
                        "LiteLLM HTTP %d (attempt %d/%d); retry in %.2fs",
                        response.status_code,
                        attempts,
                        max_retries + 1,
                        delay,
                    )
                    await asyncio.sleep(delay)
                    continue
                break

            except (httpx.TransportError, httpx.HTTPStatusError) as exc:
                if attempt < max_retries:
                    delay = min(MAX_BACKOFF, INITIAL_BACKOFF * (2**attempt))
                    delay += random.uniform(0.0, 0.1 * delay)
                    logger.warning("LiteLLM transport error (%s); retry in %.2fs", exc, delay)
                    await asyncio.sleep(delay)
                    continue
                logger.error("LiteLLM transport error exhausted retries: %s", exc)
                break
            except (ValueError, KeyError) as exc:
                logger.error("LiteLLM response parse failure: %s", exc)
                break
    finally:
        if should_close_client:
            await client.aclose()

    fb = fallback() if callable(fallback) else fallback
    return fb, {
        "model": resolved_model,
        "usage": None,
        "attempts": attempts,
        "fallback": True,
    }


__all__ = [
    "call_litellm_json",
    "byok_request_fields",
    "resolve_byok_api_key",
    "resolve_org_virtual_key",
]
