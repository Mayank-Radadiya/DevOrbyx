"""Pydantic schemas for the AI Commit Summary Generator (Task 62)."""

from enum import StrEnum

from pydantic import BaseModel, Field


class CommitChangeType(StrEnum):
    """High-level category of changes introduced by a commit."""

    FEATURE = "feature"
    BUGFIX = "bugfix"
    REFACTOR = "refactor"
    DOCS = "docs"
    TESTS = "tests"
    CHORE = "chore"
    OTHER = "other"


class CommitRiskLevel(StrEnum):
    """Assessed deployment/merge risk introduced by a commit."""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class CommitSummaryResult(BaseModel):
    """Structured LLM output schema for AI commit summaries."""

    summary: str = Field(
        ...,
        description="1-3 sentence summary of what the commit changes and why",
    )
    change_type: CommitChangeType = Field(
        default=CommitChangeType.OTHER,
        description="Category of change (feature, bugfix, refactor, docs, tests, chore, other)",
    )
    risk_level: CommitRiskLevel = Field(
        default=CommitRiskLevel.LOW,
        description="Assessed risk level (low, medium, high)",
    )
    affected_areas: list[str] = Field(
        default_factory=list,
        description="Modules or subsystems touched (e.g. ['auth', 'api/routes'])",
    )


class CommitSummaryActivityOutput(BaseModel):
    """Output returned by the generate_commit_summary_activity."""

    status: str = Field(..., description="Activity status ('success' or 'fallback_error')")
    repo_id: str = Field(..., description="Repository UUID")
    org_id: str = Field(..., description="Organization UUID")
    commit_sha: str = Field(..., description="Full commit SHA")
    summary_result: CommitSummaryResult = Field(..., description="Parsed commit summary result")
    error: str | None = Field(default=None, description="Error message if fallback was used")
