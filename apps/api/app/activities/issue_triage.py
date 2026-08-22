"""Temporal Activities for AI Issue Triage (Task 64)."""

import json
import logging
from typing import Any

from temporalio import activity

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
        )

        # Persist triage to issues table in background DB
        await persist_issue_triage_db(
            repo_id=repo_id,
            issue_number=issue_number,
            triage=triage_result,
            issue_id=issue_id,
        )

        return {
            "status": "success",
            "repo_id": str(repo_id),
            "org_id": str(org_id),
            "issue_number": issue_number,
            "issue_id": issue_id,
            "triage": triage_result.model_dump(),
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
            "error": str(exc),
        }
