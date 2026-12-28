import json
import logging
import re
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.database import get_db_pool
from app.core.litellm import byok_request_fields
from app.ingestion.embedder import normalize_uuid
from app.schemas.pr_review import (
    ApprovalStatus,
    PRReviewResult,
)
from app.services.context_assembler import build_system_prompt
from app.services.diff_sanitizer import DEFAULT_MAX_TOKENS, sanitize_and_truncate_diff
from app.services.github_auth import get_installation_access_token

logger = logging.getLogger("devorbyx.activities.pr_review")

TOO_LARGE_PR_SUMMARY = (
    "This PR is too large for automated AI review. Please break it down into smaller PRs."
)


@activity.defn(name="fetch_pr_diff_activity")
async def fetch_pr_diff_activity(
    repo_id: str,
    repo_full_name: str,
    pr_number: int,
    installation_id: int | None = None,
    max_tokens: int = DEFAULT_MAX_TOKENS,
) -> dict[str, Any]:
    """Fetches the raw pull request diff from GitHub API using an installation token,

    sanitizes lockfiles and binary diffs, and truncates to max_tokens.
    """
    logger.info(
        "Fetching diff for PR #%d in %s (repo_id=%s, installation_id=%s)",
        pr_number,
        repo_full_name,
        repo_id,
        installation_id,
    )

    token = await get_installation_access_token(installation_id)

    headers = {
        "Accept": "application/vnd.github.v3.diff",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "DevOrbit-PRReview/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    url = f"https://api.github.com/repos/{repo_full_name}/pulls/{pr_number}"

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.get(url, headers=headers)
        except Exception as exc:
            logger.error("HTTP network failure fetching PR diff from %s: %s", url, exc)
            raise ApplicationError(f"Network error fetching PR #{pr_number} diff: {exc}") from exc

    if res.status_code != 200:
        logger.error(
            "GitHub API returned HTTP %d when fetching PR #%d diff for %s: %s",
            res.status_code,
            pr_number,
            repo_full_name,
            res.text[:200],
        )
        raise ApplicationError(
            f"GitHub API returned HTTP {res.status_code} fetching PR #{pr_number} diff"
        )

    raw_diff = res.text
    sanitized_res = sanitize_and_truncate_diff(raw_diff, max_tokens=max_tokens)

    logger.info(
        "PR #%d diff fetched and sanitized: %d files, %d chars (raw: %d chars, is_truncated=%s)",
        pr_number,
        sanitized_res.total_files,
        sanitized_res.sanitized_char_count,
        sanitized_res.raw_char_count,
        sanitized_res.is_truncated,
    )

    return sanitized_res.model_dump()


@activity.defn(name="generate_ai_review_activity")
async def generate_ai_review_activity(
    repo_id: str,
    org_id: str,
    pr_number: int,
    pr_title: str,
    pr_body: str,
    diff_text: str,
    is_truncated: bool = False,
    model: str = "gpt-4o",
) -> dict[str, Any]:
    """Assembles prompt context and executes LiteLLM proxy call for structured PR review."""

    logger.info(
        "Generating AI PR review for repo %s PR #%d (diff len: %d chars, truncated=%s)",
        repo_id,
        pr_number,
        len(diff_text),
        is_truncated,
    )

    if not diff_text.strip():
        return PRReviewResult(
            summary="No reviewable code changes detected in this pull request.",
            guardrail_violations=[],
            inline_comments=[],
            approval_status=ApprovalStatus.APPROVE,
        ).model_dump()

    system_prompt = await build_system_prompt(
        repo_id=repo_id,
        org_id=org_id,
        pr_title=pr_title,
        diff_text=diff_text,
        pr_body=pr_body,
    )

    truncation_note = (
        "\n\n*Note: This diff was truncated because it exceeded maximum token limit.*"
        if is_truncated
        else ""
    )

    user_message = f"""Please review the following pull request:

**Title**: {pr_title}
**Description**:
{pr_body or "No description provided."}

**Unified Code Diff**:
```diff
{diff_text}
```{truncation_note}
"""

    proxy_url = settings.LITELLM_PROXY_URL or "http://localhost:4000"
    base_endpoint = proxy_url.rstrip("/")
    if not base_endpoint.endswith("/chat/completions"):
        if base_endpoint.endswith("/v1"):
            base_endpoint = f"{base_endpoint}/chat/completions"
        else:
            base_endpoint = f"{base_endpoint}/chat/completions"

    headers = {
        "Content-Type": "application/json",
    }
    auth_token, byok_body, key_source = await byok_request_fields(org_id, model)
    logger.info("LiteLLM call key_source=%s model=%s", key_source, model)
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"

    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0.2,
        "metadata": {
            "org_id": org_id,
            "repo_id": repo_id,
            "pr_number": str(pr_number),
        },
    }
    payload.update(byok_body)

    async with httpx.AsyncClient(timeout=120.0) as client:
        try:
            res = await client.post(base_endpoint, headers=headers, json=payload)
        except Exception as exc:
            logger.error("Failed to connect to LiteLLM proxy at %s: %s", base_endpoint, exc)
            raise ApplicationError(f"LiteLLM proxy connection failure: {exc}") from exc

    # Catch massive PR context length errors from LiteLLM proxy
    res_text = getattr(res, "text", "")
    if (
        res.status_code in (400, 413)
        or "context_length_exceeded" in res_text
        or "maximum context length" in res_text
    ):
        res_text_lower = res_text.lower()
        if (
            "context_length" in res_text_lower
            or "maximum context" in res_text_lower
            or "too large" in res_text_lower
            or "token limit" in res_text_lower
            or "tokens limit" in res_text_lower
            or res.status_code == 413
        ):
            logger.warning(
                "LiteLLM context limit exceeded for PR #%d (status %d): fallback",
                pr_number,
                res.status_code,
            )

            return PRReviewResult(
                summary=TOO_LARGE_PR_SUMMARY,
                guardrail_violations=[],
                inline_comments=[],
                approval_status=ApprovalStatus.COMMENT,
            ).model_dump()

    if res.status_code != 200:
        logger.error(
            "LiteLLM returned HTTP %d when generating PR review for PR #%d: %s",
            res.status_code,
            pr_number,
            res.text[:300],
        )
        raise ApplicationError(f"LiteLLM proxy returned HTTP {res.status_code}: {res.text[:200]}")

    try:
        response_json = res.json()
        raw_content = response_json["choices"][0]["message"]["content"]
    except Exception as exc:
        logger.error("Failed to parse LiteLLM response structure for PR #%d: %s", pr_number, exc)
        raise ApplicationError(f"Invalid LiteLLM response structure: {exc}") from exc

    # Parse and validate structured output
    parsed_dict: dict[str, Any]
    try:
        # Strip potential markdown fences if present
        clean_content = raw_content.strip()
        if clean_content.startswith("```"):
            clean_content = re.sub(r"^```(?:json)?\n?", "", clean_content)
            clean_content = re.sub(r"\n?```$", "", clean_content).strip()
        parsed_dict = json.loads(clean_content)
    except json.JSONDecodeError as exc:
        logger.warning(
            "LiteLLM returned invalid JSON for PR #%d: %s (raw: %s)",
            pr_number,
            exc,
            raw_content[:200],
        )
        return PRReviewResult(
            summary=f"Automated review completed with formatting anomalies.\n\n{raw_content[:500]}",
            guardrail_violations=[],
            inline_comments=[],
            approval_status=ApprovalStatus.COMMENT,
        ).model_dump()

    validated_result = PRReviewResult.model_validate(parsed_dict)
    return validated_result.model_dump()


@activity.defn(name="publish_pr_review_activity")
async def publish_pr_review_activity(
    repo_id: str,
    org_id: str,
    pr_number: int,
    commit_sha: str,
    repo_full_name: str,
    summary: str,
    inline_comments: list[dict[str, Any]] | None = None,
    approval_status: str = "COMMENT",
    installation_id: int | None = None,
    guardrail_violations: list[dict[str, Any]] | None = None,
    what_changed: str = "",
    why: str = "",
    impact: str = "",
) -> dict[str, Any]:
    """Publishes AI pull request summary as a PR comment (Task 63: issues:write scope)."""
    logger.info(
        "Starting publish_pr_review_activity for %s PR #%d (commit: %s, approval: %s)",
        repo_full_name,
        pr_number,
        commit_sha[:8] if commit_sha else "unknown",
        approval_status,
    )

    resolved_installation_id = installation_id
    resolved_repo_name = repo_full_name

    # Fallback to database resolution if installation_id or repo_full_name is missing
    if not resolved_installation_id or not resolved_repo_name:
        try:
            pool = await get_db_pool()
            if pool:
                async with pool.acquire() as conn:
                    row = await conn.fetchrow(
                        """
                        SELECT r.full_name, o.github_installation_id
                        FROM repos r
                        JOIN orgs o ON r.org_id = o.id
                        WHERE r.id = $1::uuid
                        """,
                        normalize_uuid(repo_id),
                    )
                    if row:
                        if not resolved_repo_name:
                            resolved_repo_name = row["full_name"]
                        if not resolved_installation_id and row["github_installation_id"]:
                            try:
                                resolved_installation_id = int(row["github_installation_id"])
                            except (ValueError, TypeError):
                                pass
        except Exception as db_err:
            logger.warning(
                "Could not resolve installation_id from DB for PR review publish: %s",
                db_err,
            )

    if not resolved_installation_id or not resolved_repo_name:
        err_msg = (
            f"Cannot publish PR review for repo_id={repo_id} PR #{pr_number}: "
            f"missing repo_full_name ({resolved_repo_name}) or "
            f"installation_id ({resolved_installation_id})"
        )
        logger.error(err_msg)
        raise ApplicationError(err_msg)

    # Persist review verdict + rationale (idempotent per repo/PR/commit).
    # Failure to persist must not block GitHub publishing.
    try:
        pool = await get_db_pool()
        if pool:
            async with pool.acquire() as conn:
                await conn.execute(
                    """
                    INSERT INTO pr_reviews
                        (org_id, repo_id, pr_number, head_sha, approval_status, summary,
                         inline_comments_count)
                    VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7)
                    ON CONFLICT (repo_id, pr_number, head_sha) DO UPDATE SET
                        approval_status = EXCLUDED.approval_status,
                        summary = EXCLUDED.summary,
                        inline_comments_count = EXCLUDED.inline_comments_count
                    """,
                    normalize_uuid(org_id),
                    normalize_uuid(repo_id),
                    pr_number,
                    commit_sha[:40],
                    approval_status[:16],
                    summary,
                    len(inline_comments or []),
                )
    except Exception as persist_err:
        logger.warning(
            "Could not persist PR review for repo %s PR #%d (non-fatal): %s",
            repo_id,
            pr_number,
            persist_err,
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

    endpoint = f"{web_base_url}/api/internal/github/pulls/review"
    headers = {
        "X-Internal-Secret": settings.require_internal_api_secret(),
        "Content-Type": "application/json",
    }
    payload = {
        "installation_id": resolved_installation_id,
        "repo_full_name": resolved_repo_name,
        "pr_number": pr_number,
        "commit_sha": commit_sha,
        "summary": summary,
        "what_changed": what_changed,
        "why": why,
        "impact": impact,
        "inline_comments": inline_comments or [],
        "guardrail_violations": guardrail_violations or [],
        "approval_status": approval_status,
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.post(endpoint, headers=headers, json=payload)
        except Exception as exc:
            logger.error(
                "HTTP network failure calling PR review publisher at %s: %s",
                endpoint,
                exc,
            )
            raise ApplicationError(f"Network error calling PR review publisher: {exc}") from exc

    if res.status_code != 200:
        logger.error(
            "Internal GitHub PR review API returned HTTP %d for %s#%d: %s",
            res.status_code,
            resolved_repo_name,
            pr_number,
            res.text[:300],
        )
        raise ApplicationError(
            f"Internal GitHub PR review API returned HTTP {res.status_code}: {res.text[:200]}"
        )

    result_data = res.json()
    logger.info(
        "Successfully published PR review for %s#%d (result: %s)",
        resolved_repo_name,
        pr_number,
        result_data,
    )
    return {
        "status": "published",
        "repo_full_name": resolved_repo_name,
        "pr_number": pr_number,
        "commit_sha": commit_sha,
        "response": result_data,
    }
