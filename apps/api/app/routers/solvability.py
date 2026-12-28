"""Internal webhook endpoint for AI-solvability scoring."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.database import get_db_pool
from app.security.internal_auth import verify_internal_api_secret
from app.services import ai_solvability
from app.services.ai_solvability import SolvabilityResult

router = APIRouter(
    prefix="/api/internal/issues",
    tags=["internal-solvability"],
    dependencies=[Depends(verify_internal_api_secret)],
)


class SolvabilityRequest(BaseModel):
    repo_id: UUID
    org_id: UUID
    title: str = Field(max_length=1024)
    body: str = Field(default="", max_length=65536)


@router.post("/solvability", response_model=SolvabilityResult)
async def score_solvability(payload: SolvabilityRequest) -> SolvabilityResult:
    """Score the issue snapshot supplied by the authenticated webhook service."""
    pool = await get_db_pool()
    permitted = await pool.fetchval(
        """
        SELECT true FROM repos
        WHERE id = $1 AND org_id = $2 AND is_active AND ai_issue_triage_enabled
        """,
        payload.repo_id,
        payload.org_id,
    )
    if not permitted:
        raise HTTPException(status_code=404, detail="Repository not found")
    return await ai_solvability.score_issue_solvability(
        repo_id=str(payload.repo_id),
        org_id=str(payload.org_id),
        title=payload.title,
        body=payload.body,
    )
