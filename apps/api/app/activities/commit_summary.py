"""Temporal Activity for the AI Commit Summary Generator (Task 62)."""

import logging
from typing import Any

from temporalio import activity

from app.schemas.commit_summary import CommitSummaryActivityOutput
from app.services.commit_summary import (
    create_safe_fallback_commit_summary,
    generate_commit_summary,
)

logger = logging.getLogger("devorbyx.activities.commit_summary")


@activity.defn(name="generate_commit_summary_activity")
async def generate_commit_summary_activity(
    repo_id: str,
    org_id: str,
    commit_sha: str,
    commit_message: str = "",
    diff: str = "",
) -> dict[str, Any]:
    """Generates a structured AI summary (what/why, change type, risk) for one commit."""
    logger.info(
        "Starting generate_commit_summary_activity for repo=%s commit=%s",
        repo_id,
        commit_sha[:12],
    )

    try:
        summary_result = await generate_commit_summary(
            repo_id=repo_id,
            org_id=org_id,
            commit_sha=commit_sha,
            commit_message=commit_message,
            diff=diff,
        )
        output = CommitSummaryActivityOutput(
            status="success",
            repo_id=str(repo_id),
            org_id=str(org_id),
            commit_sha=commit_sha,
            summary_result=summary_result,
        )
        return output.model_dump()
    except Exception as exc:
        logger.error(
            "generate_commit_summary_activity failed for repo=%s commit=%s: %s",
            repo_id,
            commit_sha[:12],
            exc,
        )
        fallback = create_safe_fallback_commit_summary(
            commit_message=commit_message,
            error_reason=str(exc),
        )
        output = CommitSummaryActivityOutput(
            status="fallback_error",
            repo_id=str(repo_id),
            org_id=str(org_id),
            commit_sha=commit_sha,
            summary_result=fallback,
            error=str(exc),
        )
        return output.model_dump()
