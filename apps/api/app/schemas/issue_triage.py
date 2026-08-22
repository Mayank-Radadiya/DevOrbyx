from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class IssueClassification(StrEnum):
    """Classification categories for incoming GitHub issues."""

    BUG = "bug"
    FEATURE_REQUEST = "feature_request"
    QUESTION = "question"
    SPAM = "spam"
    OTHER = "other"


class IssuePriority(StrEnum):
    """Assessed priority levels for issue triage."""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class IssueTriageResult(BaseModel):
    """Structured LLM output schema for AI issue triage."""

    classification: IssueClassification = Field(
        ...,
        description="Classification category (bug, feature_request, question, spam, other)",
    )
    suggested_labels: list[str] = Field(
        default_factory=list,
        description="List of suggested GitHub labels (e.g. ['bug', 'p1', 'auth'])",
    )
    priority: IssuePriority = Field(
        default=IssuePriority.MEDIUM,
        description="Assessed priority level (low, medium, high, critical)",
    )
    missing_information: list[str] = Field(
        default_factory=list,
        description="List of missing details required from author (e.g. ['reproduction steps'])",
    )
    initial_response: str = Field(
        ...,
        description="A polite, helpful response draft addressing the user",
    )
    potential_culprit_files: list[str] = Field(
        default_factory=list,
        description="List of codebase file paths from RAG context relevant to the issue",
    )


@dataclass
class IssueTriageInput:
    """Strongly typed input payload for IssueTriageWorkflow and activities."""

    repo_id: str
    org_id: str
    issue_number: int
    title: str
    body: str = ""
    issue_id: str | None = None
    installation_id: int | None = None
    repo_full_name: str | None = None


class IssueTriageActivityOutput(BaseModel):
    """Output returned by the generate_issue_triage_activity."""

    status: str = Field(..., description="Activity status ('success' or 'fallback_error')")
    repo_id: str = Field(..., description="Repository UUID")
    org_id: str = Field(..., description="Organization UUID")
    issue_number: int = Field(..., description="GitHub issue number")
    issue_id: str | None = Field(default=None, description="Database issue UUID if present")
    triage: IssueTriageResult = Field(..., description="Parsed issue triage result")
    error: str | None = Field(default=None, description="Error message if fallback was used")
    raw_response: dict[str, Any] | None = Field(
        default=None, description="Raw metadata or context information"
    )
