"""AI Issue Triage Service (Task 64).

Executes structured LLM triage via LiteLLM proxy, validating against
the IssueTriageResult Pydantic schema with prompt injection protection,
RAG context integration, and fail-safe error handling.
"""

import asyncio
import hashlib
import json
import logging
import random
from typing import Any

import asyncpg
import httpx

from app.core.config import settings
from app.core.litellm import byok_request_fields
from app.schemas.issue_triage import (
    IssueClassification,
    IssueDifficulty,
    IssuePriority,
    IssueTriageResult,
    IssueType,
)
from app.services.context_assembler import build_system_prompt

logger = logging.getLogger("devorbyx.services.issue_triage")

DEFAULT_TRIAGE_MODEL = "gpt-4o"
DEFAULT_MAX_RETRIES = 3
DEFAULT_INITIAL_BACKOFF = 1.0
DEFAULT_BACKOFF_FACTOR = 2.0
DEFAULT_MAX_BACKOFF = 15.0


def create_safe_fallback_triage(
    title: str = "",
    body: str = "",
    potential_culprit_files: list[str] | None = None,
    error_reason: str | None = None,
) -> IssueTriageResult:
    """Constructs a deterministic, safe fallback triage result when LLM call fails."""
    clean_body = body.strip() if body else ""
    is_empty_or_trivial = len(clean_body.split()) < 3

    if error_reason:
        classification = IssueClassification.OTHER
        issue_type = IssueType.OTHER
        initial_response = (
            "Thank you for opening this issue! We have received your report and our maintainers "
            "will review it shortly."
        )
        missing_info = (
            [f"Automated AI triage unavailable: {error_reason}"] if is_empty_or_trivial else []
        )
    elif is_empty_or_trivial:
        missing_info = [
            "Detailed reproduction steps",
            "Expected vs actual behavior",
            "Environment or version details",
        ]
        classification = IssueClassification.QUESTION if not clean_body else IssueClassification.BUG
        issue_type = IssueType.OTHER if not clean_body else IssueType.BUG
        initial_response = (
            "Thank you for reporting this issue! To help us investigate and resolve this quickly, "
            "could you please provide more details, such as reproduction instructions and logs?"
        )
    else:
        classification = IssueClassification.OTHER
        issue_type = IssueType.OTHER
        initial_response = (
            "Thank you for opening this issue! We have received your report and our maintainers "
            "will review it shortly."
        )
        missing_info = []

    files = potential_culprit_files or []
    is_low_qual = is_empty_or_trivial or len(missing_info) > 0
    qual_score = 0.3 if is_low_qual else (0.5 if error_reason else 0.8)
    return IssueTriageResult(
        classification=classification,
        type=issue_type,
        difficulty=IssueDifficulty.MEDIUM,
        confidence=0.5 if error_reason else (0.6 if is_empty_or_trivial else 0.75),
        suggested_labels=["needs-triage"] if not is_empty_or_trivial else ["needs-info"],
        priority=IssuePriority.MEDIUM,
        missing_information=missing_info,
        initial_response=initial_response,
        potential_culprit_files=files,
        likely_files=files,
        is_low_quality=is_low_qual,
        quality_score=qual_score,
    )


def refine_short_or_empty_issue_triage(
    triage: IssueTriageResult,
    title: str,
    body: str = "",
) -> IssueTriageResult:
    """Enforces that empty or extremely brief issue bodies reliably request missing details."""
    clean_body = body.strip() if body else ""
    word_count = len(clean_body.split())

    if word_count < 3 and triage.classification in (
        IssueClassification.BUG,
        IssueClassification.OTHER,
    ):
        triage.is_low_quality = True
        triage.quality_score = 0.3
        missing = list(triage.missing_information)
        standard_missing = [
            "Step-by-step reproduction instructions",
            "Expected behavior vs actual outcome",
            "System or browser environment details",
        ]
        for item in standard_missing:
            if item not in missing:
                missing.append(item)
        triage.missing_information = missing

        if (
            "reproduction" not in triage.initial_response.lower()
            and "details" not in triage.initial_response.lower()
        ):
            triage.initial_response = (
                "Thank you for opening this issue! Could you please provide additional details, "
                "such as steps to reproduce and environment logs, so we can assist you better?"
            )
    elif len(triage.missing_information) > 0:
        triage.is_low_quality = True
        triage.quality_score = min(triage.quality_score, 0.5)

    return triage


async def call_litellm_triage(
    system_prompt: str,
    user_prompt: str,
    repo_id: str,
    org_id: str,
    issue_number: int = 0,
    issue_id: str | None = None,
    model: str = DEFAULT_TRIAGE_MODEL,
    proxy_url: str | None = None,
    api_key: str | None = None,
    client: httpx.AsyncClient | None = None,
    max_retries: int = DEFAULT_MAX_RETRIES,
    initial_backoff: float = DEFAULT_INITIAL_BACKOFF,
    backoff_factor: float = DEFAULT_BACKOFF_FACTOR,
    max_backoff: float = DEFAULT_MAX_BACKOFF,
    potential_culprit_files: list[str] | None = None,
) -> IssueTriageResult:
    """Dispatches triage prompt to LiteLLM /chat/completions enforcing structured output."""
    base_url = (proxy_url or settings.LITELLM_PROXY_URL or "http://localhost:4000").rstrip("/")
    endpoint = f"{base_url}/chat/completions"

    headers: dict[str, str] = {"Content-Type": "application/json"}
    auth_token, byok_body, key_source = await byok_request_fields(org_id, model, api_key)
    logger.info("LiteLLM call key_source=%s model=%s", key_source, model)
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"

    schema = IssueTriageResult.model_json_schema()
    payload: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "issue_triage_result",
                "schema": schema,
                "strict": True,
            },
        },
        "metadata": {
            "org_id": org_id,
            "repo_id": repo_id,
            "issue_number": str(issue_number),
            "issue_id": issue_id or "",
        },
    }
    payload.update(byok_body)

    should_close_client = False
    if client is None:
        client = httpx.AsyncClient(timeout=60.0)
        should_close_client = True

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

                    result = IssueTriageResult.model_validate(parsed_dict)
                    return result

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
                    else:
                        logger.error("LiteLLM triage 429 exhausted after %d retries", max_retries)
                        return create_safe_fallback_triage(
                            title="",
                            potential_culprit_files=potential_culprit_files,
                            error_reason="Rate limit exceeded",
                        )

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
                    else:
                        logger.error(
                            "LiteLLM triage HTTP %d exhausted retries", response.status_code
                        )
                        return create_safe_fallback_triage(
                            title="",
                            potential_culprit_files=potential_culprit_files,
                            error_reason=f"Server error {response.status_code}",
                        )

                logger.error(
                    "LiteLLM triage HTTP %d: %s", response.status_code, response.text[:200]
                )
                return create_safe_fallback_triage(
                    title="",
                    potential_culprit_files=potential_culprit_files,
                    error_reason=f"HTTP {response.status_code}",
                )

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
                else:
                    logger.error("LiteLLM triage failed after %d retries: %s", max_retries, exc)
                    return create_safe_fallback_triage(
                        title="",
                        potential_culprit_files=potential_culprit_files,
                        error_reason=str(exc),
                    )

        return create_safe_fallback_triage(
            title="",
            potential_culprit_files=potential_culprit_files,
            error_reason="Max retries reached",
        )
    finally:
        if should_close_client:
            await client.aclose()


async def triage_issue(
    repo_id: str,
    org_id: str,
    title: str,
    body: str = "",
    issue_number: int = 0,
    issue_id: str | None = None,
    labels: list[str] | None = None,
    pool: asyncpg.Pool | None = None,
    client: httpx.AsyncClient | None = None,
    model: str = DEFAULT_TRIAGE_MODEL,
) -> IssueTriageResult:
    """Orchestrates RAG prompt assembly and structured LLM triage execution."""
    # Hash, never log raw titles: pre-redaction user text must not reach app logs.
    title_fingerprint = hashlib.sha256(title.encode()).hexdigest()[:12]
    logger.info(
        "Triaging issue #%d for repo=%s org=%s: len=%d sha256:%s",
        issue_number,
        repo_id,
        org_id,
        len(title),
        title_fingerprint,
    )

    # 1. Build prompt with RAG context, Guardrails, and injection isolation
    system_prompt, user_prompt, metadata = await build_system_prompt(
        repo_id=repo_id,
        org_id=org_id,
        title=title,
        body=body,
        labels=labels,
        pool=pool,
    )

    culprit_files = metadata.get("potential_culprit_files", [])

    # 2. Call LiteLLM proxy with structured output schema and retry policy
    triage_result = await call_litellm_triage(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        repo_id=repo_id,
        org_id=org_id,
        issue_number=issue_number,
        issue_id=issue_id,
        model=model,
        client=client,
        potential_culprit_files=culprit_files,
    )

    # 3. Ensure culprit files from RAG are retained if LLM omitted them
    if not triage_result.potential_culprit_files and culprit_files:
        triage_result.potential_culprit_files = culprit_files

    # 4. Refine short or empty issues
    triage_result = refine_short_or_empty_issue_triage(triage_result, title=title, body=body)

    logger.info(
        "Issue #%d triaged: classification=%s, priority=%s",
        issue_number,
        triage_result.classification.value,
        triage_result.priority.value,
    )

    return triage_result
