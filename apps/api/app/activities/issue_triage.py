"""Temporal Activities for AI Issue Triage (Tasks 64-65: triage function + automation)."""

import json
import logging
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid
from app.schemas.issue_triage import IssueTriageResult
from app.services.issue_triage import create_safe_fallback_triage, triage_issue

logger = logging.getLogger("devorbyx.activities.issue_triage")

UPDATE_ISSUE_TRIAGE_SQL = """
    UPDATE issues
    SET ai_triage = $1::jsonb,
        updated_at = NOW()
    WHERE (id = $2::uuid) OR (repo_id = $3::uuid AND github_issue_number = $4)
"""


async def persist_issue_triage_db(
    repo_id: str,
    issue_number: int,
    triage: IssueTriageResult,
    issue_id: str | None = None,
) -> bool:
    """Updates the issues table in PostgreSQL with the generated AI triage summary."""
    try:
        pool = await get_db_pool()
        if pool is None:
            return False

        repo_uuid = normalize_uuid(repo_id)
        issue_uuid = normalize_uuid(issue_id) if issue_id else repo_uuid
        triage_json = json.dumps(triage.model_dump())

        async with pool.acquire() as conn:
            await conn.execute(
                UPDATE_ISSUE_TRIAGE_SQL,
                triage_json,
                issue_uuid,
                repo_uuid,
                issue_number,
            )
        return True
    except Exception as exc:
        logger.warning(
            "Could not persist ai_triage to DB for repo=%s issue=#%d: %s",
            repo_id,
            issue_number,
            exc,
        )
        return False


@activity.defn(name="generate_issue_triage_activity")
async def generate_issue_triage_activity(
    repo_id: str,
    org_id: str,
    issue_number: int,
    title: str,
    body: str = "",
    issue_id: str | None = None,
    labels: list[str] | None = None,
) -> dict[str, Any]:
    """Generates AI triage classification, labels, priority, and draft response for an issue."""
    logger.info(
        "Starting generate_issue_triage_activity for repo=%s, issue=#%d",
        repo_id,
        issue_number,
    )

    try:
        triage_result = await triage_issue(
            repo_id=repo_id,
            org_id=org_id,
            title=title,
            body=body,
            issue_number=issue_number,
            issue_id=issue_id,
            labels=labels,
        )

        # Persist triage to issues table in background DB
        await persist_issue_triage_db(
            repo_id=repo_id,
            issue_number=issue_number,
            triage=triage_result,
            issue_id=issue_id,
        )

        config_data: dict[str, Any] = {}
        try:
            from app.services.config_sync import resolve_effective_config

            config_data = await resolve_effective_config(repo_id)
        except Exception as cfg_err:
            logger.debug("Could not resolve effective config for repo %s: %s", repo_id, cfg_err)

        return {
            "status": "success",
            "repo_id": str(repo_id),
            "org_id": str(org_id),
            "issue_number": issue_number,
            "issue_id": issue_id,
            "triage": triage_result.model_dump(),
            "config": config_data,
        }
    except Exception as exc:
        logger.error(
            "generate_issue_triage_activity failed for repo=%s issue=#%d: %s",
            repo_id,
            issue_number,
            exc,
            exc_info=True,
        )
        fallback = create_safe_fallback_triage(
            title=title,
            body=body,
            error_reason=str(exc),
        )
        await persist_issue_triage_db(
            repo_id=repo_id,
            issue_number=issue_number,
            triage=fallback,
            issue_id=issue_id,
        )
        return {
            "status": "fallback_error",
            "repo_id": str(repo_id),
            "org_id": str(org_id),
            "issue_number": issue_number,
            "issue_id": issue_id,
            "triage": fallback.model_dump(),
            "config": {},
            "error": str(exc),
        }


@activity.defn(name="publish_issue_triage_activity")
async def publish_issue_triage_activity(
    repo_id: str,
    org_id: str,
    issue_number: int,
    initial_response: str,
    suggested_labels: list[str] | None = None,
    installation_id: int | None = None,
    repo_full_name: str | None = None,
) -> dict[str, Any]:
    """Publishes AI issue triage results (comment and labels) back to GitHub
    via Next.js internal API.

    Resolves repository full name and GitHub App installation ID from PostgreSQL if not provided.
    """
    logger.info(
        "Starting publish_issue_triage_activity for repo_id=%s, issue=#%d",
        repo_id,
        issue_number,
    )

    resolved_repo_name = repo_full_name
    resolved_installation_id = installation_id

    # Fallback to database resolution if repo metadata is omitted
    if not resolved_repo_name or not resolved_installation_id:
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
            logger.warning("Could not resolve repo/installation metadata from DB: %s", db_err)

    if not resolved_repo_name or not resolved_installation_id:
        err_msg = (
            f"Cannot publish issue triage for repo_id={repo_id} issue #{issue_number}: "
            f"missing repo_full_name ({resolved_repo_name}) or "
            f"installation_id ({resolved_installation_id})"
        )
        logger.error(err_msg)
        raise ApplicationError(err_msg)

    web_base_url = (
        getattr(settings, "NEXT_PUBLIC_APP_URL", None)
        or getattr(settings, "WEB_APP_URL", None)
        or (
            "https://app.devorbit.io"
            if getattr(settings, "ENVIRONMENT", "") == "production"
            else "http://localhost:3000"
        )
    ).rstrip("/")

    endpoint = f"{web_base_url}/api/internal/github/issues/triage"
    headers = {
        "X-Internal-Secret": settings.require_internal_api_secret(),
        "Content-Type": "application/json",
    }
    payload = {
        "installation_id": resolved_installation_id,
        "repo_full_name": resolved_repo_name,
        "issue_number": issue_number,
        "initial_response": initial_response,
        "suggested_labels": suggested_labels or [],
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.post(endpoint, headers=headers, json=payload)
        except Exception as exc:
            logger.error(
                "HTTP network failure calling issue triage publisher at %s: %s",
                endpoint,
                exc,
            )
            raise ApplicationError(f"Network error calling issue triage publisher: {exc}") from exc

    if res.status_code != 200:
        logger.error(
            "Internal GitHub issue triage API returned HTTP %d for %s#%d: %s",
            res.status_code,
            resolved_repo_name,
            issue_number,
            res.text[:300],
        )
        raise ApplicationError(
            f"Internal GitHub issue triage API returned HTTP {res.status_code}: {res.text[:200]}"
        )

    result_data = res.json()
    logger.info(
        "Successfully published issue triage for %s#%d (result: %s)",
        resolved_repo_name,
        issue_number,
        result_data,
    )
    return {
        "status": "published",
        "repo_full_name": resolved_repo_name,
        "issue_number": issue_number,
        "response": result_data,
    }
