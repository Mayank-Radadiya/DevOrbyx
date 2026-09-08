"""AI-solvability scoring (Tasks 163-164). Routes via LiteLLM proxy; enum-validated."""

import hashlib
import json
import logging
from datetime import UTC, datetime
from typing import Any, Literal

import httpx
from pydantic import BaseModel, field_validator

from app.core.config import settings
from app.core.litellm import byok_request_fields

logger = logging.getLogger("devorbyx.services.ai_solvability")

SolvabilityScore = Literal["high", "medium", "low"]
VALID_SCORES = ("high", "medium", "low")
RESCORE_DEBOUNCE_SECONDS = 300


class SolvabilityResult(BaseModel):
    score: str
    reasoning: str = ""
    content_hash: str = ""
    scored_at: str = ""

    @field_validator("score", mode="before")
    @classmethod
    def validate_score(cls, v: Any) -> str:
        return v if v in VALID_SCORES else "medium"


def content_hash(title: str, body: str = "") -> str:
    return hashlib.sha256(f"{title}\n{body or ''}".encode()).hexdigest()[:16]


def should_rescore(existing: dict | None, new_hash: str, now: datetime | None = None) -> bool:
    """Debounce: skip when hash unchanged or last score <5min ago."""
    if not existing or not existing.get("score"):
        return True
    if existing.get("content_hash") == new_hash:
        return False
    try:
        scored = datetime.fromisoformat(existing.get("scored_at", ""))
        ref = now or datetime.now(UTC)
        if scored.tzinfo is None:
            scored = scored.replace(tzinfo=UTC)
        if (ref - scored).total_seconds() < RESCORE_DEBOUNCE_SECONDS:
            return False
    except (ValueError, TypeError):
        return True
    return True


async def score_issue_solvability(
    repo_id: str,
    org_id: str,
    title: str,
    body: str = "",
    model: str = "gpt-4o-mini",
    client: httpx.AsyncClient | None = None,
) -> SolvabilityResult:
    chash = content_hash(title, body)
    base_url = (settings.LITELLM_PROXY_URL or "http://localhost:4000").rstrip("/")
    headers = {"Content-Type": "application/json"}
    auth_token, byok_body, _ = await byok_request_fields(org_id, model, None)
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"
    payload: dict[str, Any] = {
        "model": model,
        "messages": [
            {
                "role": "system",
                "content": (
                    "Rate AI-solvability of this GitHub issue. "
                    "Reply JSON {score: high|medium|low, reasoning}."
                ),
            },
            {"role": "user", "content": f"Title: {title}\nBody: {(body or '')[:4000]}"},
        ],
        "response_format": {"type": "json_object"},
        "metadata": {"org_id": org_id, "repo_id": repo_id},
    }
    payload.update(byok_body)
    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=30.0)
        close = True
    try:
        resp = await client.post(f"{base_url}/chat/completions", json=payload, headers=headers)
        if resp.status_code == 200:
            data = resp.json()
            raw = data.get("choices", [{}])[0].get("message", {}).get("content", "{}")
            parsed = json.loads(raw) if isinstance(raw, str) else raw
            score = parsed.get("score") if isinstance(parsed, dict) else None
            reasoning = parsed.get("reasoning", "") if isinstance(parsed, dict) else ""
            if score not in VALID_SCORES:
                score = "medium"
            return SolvabilityResult(
                score=score,
                reasoning=str(reasoning)[:2000],
                content_hash=chash,
                scored_at=datetime.now(UTC).isoformat(),
            )
    except Exception as exc:  # fail-safe: never block ingestion
        logger.warning("solvability LLM failed: %s", exc)
    finally:
        if close:
            await client.aclose()
    return SolvabilityResult(
        score="medium",
        reasoning="fallback: LLM unavailable",
        content_hash=chash,
        scored_at=datetime.now(UTC).isoformat(),
    )
