from enum import StrEnum

from pydantic import BaseModel, Field


class ApprovalStatus(StrEnum):
    """Review approval verdict."""

    APPROVE = "APPROVE"
    REQUEST_CHANGES = "REQUEST_CHANGES"
    COMMENT = "COMMENT"


class GuardrailViolation(BaseModel):
    """A violation of an active organization or repository guardrail rule."""

    rule: str = Field(description="The name or title of the violated guardrail rule.")
    explanation: str = Field(
        description="Clear technical explanation of why and how this code violates the guardrail."
    )
    file_path: str | None = Field(
        default=None,
        description="Relative file path where the guardrail violation occurs.",
    )
    line_number: int | None = Field(
        default=None,
        description="Line number in the modified diff where the violation occurs, if applicable.",
    )


class InlineComment(BaseModel):
    """Actionable line-specific feedback or suggested fix."""

    file_path: str = Field(description="Relative file path for the inline comment.")
    line_number: int = Field(
        description="Line number in the new/modified file corresponding to the diff."
    )
    comment: str = Field(
        description="Constructive, concise code review feedback or suggested replacement."
    )


class PRReviewResult(BaseModel):
    """Structured AI pull request code review result.

    Carries the Task 62 commit-summary contract (what_changed / why / impact)
    alongside review-specific findings so PR summaries match Epic 6 shape.
    """

    summary: str = Field(
        description="High-level overview of PR changes, architectural impact, and review verdict."
    )
    what_changed: str = Field(
        default="",
        description="Concise description of what the diff changes (Task 62 contract).",
    )
    why: str = Field(
        default="",
        description="Inferred motivation or intent behind the changes (Task 62 contract).",
    )
    impact: str = Field(
        default="",
        description="Expected impact on behavior, users, or subsystems (Task 62 contract).",
    )
    guardrail_violations: list[GuardrailViolation] = Field(
        default_factory=list,
        description="List of detected repository or organizational guardrail violations.",
    )
    inline_comments: list[InlineComment] = Field(
        default_factory=list,
        description="Targeted inline comments for specific lines in changed files.",
    )
    approval_status: ApprovalStatus = Field(
        description="Overall decision: APPROVE if clean, REQUEST_CHANGES if breaking, COMMENT."
    )


class PRDiffResult(BaseModel):
    """Sanitized and token-bounded git diff result."""

    diff: str = Field(
        description="Sanitized unified diff text (lockfiles/binaries stripped, length capped)."
    )
    files_changed: list[str] = Field(
        default_factory=list,
        description="List of file paths included in the sanitized diff.",
    )
    is_truncated: bool = Field(
        default=False,
        description="Whether the diff was truncated due to exceeding token limits.",
    )
    truncation_reason: str | None = Field(
        default=None,
        description="Explanation if the diff was truncated.",
    )
    total_files: int = Field(
        default=0,
        description="Total count of files included in the sanitized diff.",
    )
    raw_char_count: int = Field(
        default=0,
        description="Character count of raw unmodified diff.",
    )
    sanitized_char_count: int = Field(
        default=0,
        description="Character count of sanitized diff.",
    )
