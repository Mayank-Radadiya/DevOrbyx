"""AI Commit Summary Generator service (Task 62).

Executes structured LLM summarization of commit diffs via the LiteLLM proxy,
validating against the CommitSummaryResult Pydantic schema with retries and a
deterministic fail-safe fallback. Mirrors the issue triage service pattern.
"""

import asyncio
import json
import logging
import random
from typing import Any

import httpx

from app.core.config import settings
from app.core.litellm import byok_request_fields
from app.schemas.commit_summary import (
    CommitChangeType,
    CommitRiskLevel,
    CommitSummaryResult,
)

logger = logging.getLogger("devorbyx.services.commit_summary")

DEFAULT_COMMIT_SUMMARY_MODEL = "gpt-4o"
DEFAULT_MAX_RETRIES = 3
DEFAULT_INITIAL_BACKOFF = 1.0
DEFAULT_BACKOFF_FACTOR = 2.0
DEFAULT_MAX_BACKOFF = 15.0
MAX_DIFF_CHARS = 16_000  # ponytail: hard truncation; chunk diffs if summaries suffer
MAX_COMMIT_MESSAGE_CHARS = 2_000


def create_safe_fallback_commit_summary(
    commit_message: str = "",
    error_reason: str | None = None,
) -> CommitSummaryResult:
    """Constructs a deterministic fallback summary when the LLM call fails."""
    first_line = (commit_message or "").strip().splitlines()
    what_changed = first_line[0][:500] if first_line else "No commit message provided."
    why = "Determined from the commit message; AI analysis unavailable."
    impact = "Unknown."
    if error_reason:
        what_changed = f"{what_changed} (AI summary unavailable: {error_reason})"
        why = f"AI analysis failed ({error_reason}); intent inferred from commit message only."
    return CommitSummaryResult(
        what_changed=what_changed,
        why=why,
        impact=impact,
        change_type=CommitChangeType.OTHER,
        risk_level=CommitRiskLevel.LOW,
        affected_areas=[],
    )


def build_commit_summary_prompts(
    commit_message: str,
    diff: str,
) -> tuple[str, str]:
    """Builds the system and user prompts for commit summarization.

    The diff is fenced to isolate it from prompt injection, mirroring the
    guardrail approach used by the issue triage pipeline.
    """
    safe_message = commit_message[:MAX_COMMIT_MESSAGE_CHARS]
    safe_diff = diff[:MAX_DIFF_CHARS]
    system_prompt = (
        "You are DevOrbit's commit summarizer. Analyze the provided git diff and commit "
        "message, then produce a concise structured summary with exactly three parts: "
        "what_changed (WHAT the diff changes), why (the intent or motivation), and impact "
        "(effects on behavior, APIs, performance, or risk). Base your analysis ONLY on "
        "the provided diff and message; never invent changes that are not present."
    )
    user_prompt = (
        f"Summarize the following commit.\n\n"
        f"<CommitMessage>\n{safe_message}\n</CommitMessage>\n\n"
        f"<CommitDiff>\n{safe_diff}\n</CommitDiff>"
    )
    return system_prompt, user_prompt


async def call_litellm_commit_summary(
    system_prompt: str,
    user_prompt: str,
    repo_id: str,
    org_id: str,
    commit_sha: str = "",
    model: str = DEFAULT_COMMIT_SUMMARY_MODEL,
    proxy_url: str | None = None,
    api_key: str | None = None,
    client: httpx.AsyncClient | None = None,
    max_retries: int = DEFAULT_MAX_RETRIES,
    initial_backoff: float = DEFAULT_INITIAL_BACKOFF,
    backoff_factor: float = DEFAULT_BACKOFF_FACTOR,
    max_backoff: float = DEFAULT_MAX_BACKOFF,
    fallback_message: str = "",
) -> CommitSummaryResult:
    """Dispatches commit summary prompt to LiteLLM /chat/completions enforcing structured output."""
    base_url = (proxy_url or settings.LITELLM_PROXY_URL or "http://localhost:4000").rstrip("/")
    endpoint = f"{base_url}/chat/completions"

    headers: dict[str, str] = {"Content-Type": "application/json"}
    auth_token, byok_body, key_source = await byok_request_fields(org_id, model, api_key)
    logger.info("LiteLLM call key_source=%s model=%s", key_source, model)
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"

    schema = CommitSummaryResult.model_json_schema()
    payload: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "commit_summary_result",
                "schema": schema,
                "strict": True,
            },
        },
        "metadata": {
            "org_id": org_id,
            "repo_id": repo_id,
            "commit_sha": commit_sha[:12],
        },
    }
    payload.update(byok_body)

    should_close_client = False
    if client is None:
        client = httpx.AsyncClient(timeout=60.0)
        should_close_client = True

    def _fallback(reason: str) -> CommitSummaryResult:
        return create_safe_fallback_commit_summary(
            commit_message=fallback_message, error_reason=reason
        )

    try:
        for attempt in range(max_retries + 1):
            try:
                response = await client.post(endpoint, json=payload, headers=headers)

                # Fallback to /v1/chat/completions on 404
                if response.status_code == 404 and not endpoint.endswith("/v1/chat/completions"):
                    fallback_endpoint = f"{base_url}/v1/chat/completions"
                    response = await client.post(fallback_endpoint, json=payload, headers=headers)
                    if response.status_code != 404:
                        endpoint = fallback_endpoint

                # Fallback to json_object if json_schema is rejected with 400
                is_schema = payload.get("response_format", {}).get("type") == "json_schema"
                if response.status_code == 400 and is_schema:
                    logger.debug("Falling back to json_object mode on HTTP 400")
                    payload["response_format"] = {"type": "json_object"}
                    response = await client.post(endpoint, json=payload, headers=headers)

                if response.status_code == 200:
                    raw_data = response.json()
                    data = await raw_data if asyncio.iscoroutine(raw_data) else raw_data
                    choices = data.get("choices", [])
                    if not choices:
                        raise ValueError("LiteLLM returned 200 OK but empty choices array")

                    raw_content = choices[0].get("message", {}).get("content", "")
                    if isinstance(raw_content, str):
                        clean_json_str = raw_content.strip()
                        if clean_json_str.startswith("```json"):
                            clean_json_str = clean_json_str[7:]
                        elif clean_json_str.startswith("```"):
                            clean_json_str = clean_json_str[3:]
                        if clean_json_str.endswith("```"):
                            clean_json_str = clean_json_str[:-3]
                        clean_json_str = clean_json_str.strip()
                        parsed_dict = json.loads(clean_json_str)
                    elif isinstance(raw_content, dict):
                        parsed_dict = raw_content
                    else:
                        raise ValueError(f"Unexpected content type: {type(raw_content)}")

                    return CommitSummaryResult.model_validate(parsed_dict)

                # 429 Rate limit backoff
                if response.status_code == 429:
                    retry_after = response.headers.get("Retry-After")
                    if retry_after and retry_after.replace(".", "", 1).isdigit():
                        delay = float(retry_after)
                    else:
                        delay = min(max_backoff, initial_backoff * (backoff_factor**attempt))
                    delay += random.uniform(0.0, 0.1 * delay)

                    if attempt < max_retries:
                        logger.warning(
                            "LiteLLM 429 rate limit (attempt %d/%d). Retry in %.2fs",
                            attempt + 1,
                            max_retries,
                            delay,
                        )
                        await asyncio.sleep(delay)
                        continue
                    logger.error(
                        "LiteLLM commit summary 429 exhausted after %d retries", max_retries
                    )
                    return _fallback("Rate limit exceeded")

                # 5xx Transient server error backoff
                if response.status_code in (500, 502, 503, 504):
                    delay = min(max_backoff, initial_backoff * (backoff_factor**attempt))
                    delay += random.uniform(0.0, 0.1 * delay)
                    if attempt < max_retries:
                        logger.warning(
                            "LiteLLM HTTP %d on attempt %d/%d. Retry in %.2fs",
                            response.status_code,
                            attempt + 1,
                            max_retries,
                            delay,
                        )
                        await asyncio.sleep(delay)
                        continue
                    logger.error(
                        "LiteLLM commit summary HTTP %d exhausted retries",
                        response.status_code,
                    )
                    return _fallback(f"Server error {response.status_code}")

                logger.error(
                    "LiteLLM commit summary HTTP %d: %s", response.status_code, response.text[:200]
                )
                return _fallback(f"HTTP {response.status_code}")

            except (
                httpx.TransportError,
                httpx.TimeoutException,
                json.JSONDecodeError,
                ValueError,
            ) as exc:
                delay = min(max_backoff, initial_backoff * (backoff_factor**attempt))
                delay += random.uniform(0.0, 0.1 * delay)
                if attempt < max_retries:
                    logger.warning(
                        "LiteLLM network/parse error (%s) attempt %d/%d. Retry in %.2fs",
                        exc,
                        attempt + 1,
                        max_retries,
                        delay,
                    )
                    await asyncio.sleep(delay)
                    continue
                logger.error("LiteLLM commit summary failed after %d retries: %s", max_retries, exc)
                return _fallback(str(exc))

        return _fallback("Max retries reached")
    finally:
        if should_close_client:
            await client.aclose()


async def generate_commit_summary(
    repo_id: str,
    org_id: str,
    commit_sha: str,
    commit_message: str = "",
    diff: str = "",
    client: httpx.AsyncClient | None = None,
    model: str = DEFAULT_COMMIT_SUMMARY_MODEL,
) -> CommitSummaryResult:
    """Orchestrates prompt assembly and structured LLM commit summarization."""
    # Hash, never log raw messages/diffs: pre-redaction content must not reach app logs.
    sha_fingerprint = commit_sha[:12] if commit_sha else "unknown"
    logger.info(
        "Generating commit summary for repo=%s org=%s commit=%s diff_len=%d",
        repo_id,
        org_id,
        sha_fingerprint,
        len(diff),
    )

    system_prompt, user_prompt = build_commit_summary_prompts(
        commit_message=commit_message,
        diff=diff,
    )

    result = await call_litellm_commit_summary(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        repo_id=repo_id,
        org_id=org_id,
        commit_sha=commit_sha,
        model=model,
        client=client,
        fallback_message=commit_message,
    )

    logger.info(
        "Commit %s summarized: change_type=%s, risk_level=%s, impact_len=%d",
        sha_fingerprint,
        result.change_type.value,
        result.risk_level.value,
        len(result.impact),
    )
    return result
