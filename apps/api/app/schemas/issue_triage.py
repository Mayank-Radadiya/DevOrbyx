from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field, model_validator


class IssueDifficulty(StrEnum):
    """Assessed difficulty levels for issue resolution."""

    EASY = "easy"
    MEDIUM = "medium"
    HARD = "hard"


class IssueType(StrEnum):
    """Broad category type for GitHub issues matching Task 64 spec."""

    BUG = "bug"
    FEATURE = "feature"
    DOCS = "docs"
    CHORE = "chore"
    OTHER = "other"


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
        default=IssueClassification.OTHER,
        description="Classification category (bug, feature_request, question, spam, other)",
    )
    type: IssueType = Field(
        default=IssueType.BUG,
        description="High-level category type (bug, feature, docs, chore, other)",
    )
    difficulty: IssueDifficulty = Field(
        default=IssueDifficulty.MEDIUM,
        description="Assessed difficulty level (easy, medium, hard)",
    )
    confidence: float = Field(
        default=0.85,
        ge=0.0,
        le=1.0,
        description="Confidence score of triage assessment between 0.0 and 1.0",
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
    likely_files: list[str] = Field(
        default_factory=list,
        description="Likely files relevant to the issue (Task.md spec)",
    )
    is_low_quality: bool = Field(
        default=False,
        description="Whether the issue is assessed as low-quality or lacking required context",
    )
    quality_score: float = Field(
        default=1.0,
        ge=0.0,
        le=1.0,
        description="Quality score of the issue (0.0=lowest, 1.0=highest)",
    )

    @model_validator(mode="before")
    @classmethod
    def sync_triage_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            # Sync potential_culprit_files <-> likely_files
            if "potential_culprit_files" in data and not data.get("likely_files"):
                data["likely_files"] = data["potential_culprit_files"]
            elif "likely_files" in data and not data.get("potential_culprit_files"):
                data["potential_culprit_files"] = data["likely_files"]

            # Derive is_low_quality and quality_score
            missing_info = data.get("missing_information") or []
            if "is_low_quality" not in data:
                if len(missing_info) > 0 or float(data.get("quality_score", 1.0)) < 0.7:
                    data["is_low_quality"] = True
                else:
                    data["is_low_quality"] = False
            if "quality_score" not in data:
                if data.get("is_low_quality"):
                    data["quality_score"] = 0.4
                else:
                    data["quality_score"] = 1.0
            elif float(data.get("quality_score", 1.0)) < 0.7:
                data["is_low_quality"] = True

            # Sync classification <-> type
            if "classification" in data and "type" not in data:
                cls_val = str(data["classification"]).lower()
                if cls_val in ("bug",):
                    data["type"] = "bug"
                elif cls_val in ("feature_request", "feature"):
                    data["type"] = "feature"
                elif cls_val in ("question",):
                    data["type"] = "other"
                elif cls_val in ("spam",):
                    data["type"] = "other"
                elif cls_val in ("docs", "chore"):
                    data["type"] = cls_val
                else:
                    data["type"] = "other"
            elif "type" in data and "classification" not in data:
                t_val = str(data["type"]).lower()
                if t_val == "feature":
                    data["classification"] = "feature_request"
                elif t_val in ("bug", "other"):
                    data["classification"] = t_val
                elif t_val in ("docs", "chore"):
                    data["classification"] = "other"
        return data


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
    labels: list[str] = field(default_factory=list)
    config: dict[str, Any] | None = None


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
