"""Schemas for Epic 7 Run workflow (Tasks 67-71): work-plan generation & approval."""

from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


@dataclass
class RunWorkflowInput:
    """Payload handed to RunWorkflow by the API layer."""

    run_id: str
    repo_id: str
    org_id: str
    triggered_by_user_id: str | None = None
    issue_id: str | None = None
    title: str = ""
    body: str = ""
    ci_failure_id: str | None = None
    is_synthetic: bool = False


class PlanStepStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    SKIPPED = "skipped"


class WorkPlanStep(BaseModel):
    """A single step in the AI-generated work plan."""

    id: str = Field(description="Stable identifier for the step, e.g. 'step-1'")
    description: str = Field(description="What this step does and why")
    files_to_modify: list[str] = Field(
        default_factory=list,
        alias="files_to_modify",
        description="Repo-relative file paths this step modifies",
    )
    estimated_lines: int = Field(
        default=0,
        ge=0,
        description="Estimated lines changed by this step",
    )

    model_config = {"populate_by_name": True}

    @property
    def legacy_files(self) -> list[str]:
        return self.files_to_modify


class WorkPlanRiskAssessment(BaseModel):
    blast_radius: str = Field(
        default="low", description="One of low|medium|high describing overall change risk"
    )
    modified_files_count: int = Field(default=0, ge=0)
    critical_files_count: int = Field(default=0, ge=0)


class WorkPlanResult(BaseModel):
    """Structured work plan produced by the LLM (Task 67 acceptance shape).

    Field names are snake_case internally; persisted payloads are converted to
    the camelCase shared-types PlanPayload contract before writing to runs.plan.
    """

    summary: str = Field(description="One-paragraph description of the planned change")
    steps: list[WorkPlanStep] = Field(default_factory=list, min_length=1)
    risk_assessment: WorkPlanRiskAssessment | None = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    testing_strategy: str = Field(
        default="", description="Concrete test/verification strategy; MUST always be populated"
    )
    estimated_total_files: int = Field(default=0, ge=0)
    estimated_total_lines: int = Field(default=0, ge=0)

    def to_camel_payload(self) -> dict[str, Any]:
        """Convert to the camelCase PlanPayload schema stored in runs.plan.

        Steps carry the Task 67 contract fields (filesToModify, estimatedLines);
        a mirrored legacy ``files`` key keeps older consumers (Gate A fallback,
        existing TS readers) working on plans persisted before the rename.
        """
        return {
            "summary": self.summary,
            "steps": [
                {
                    "id": s.id,
                    "description": s.description,
                    "filesToModify": s.files_to_modify,
                    "estimatedLines": s.estimated_lines,
                    "files": s.files_to_modify,
                }
                for s in self.steps
            ],
            **(
                {
                    "riskAssessment": {
                        "blastRadius": self.risk_assessment.blast_radius,
                        "modifiedFilesCount": self.risk_assessment.modified_files_count,
                        "criticalFilesCount": self.risk_assessment.critical_files_count,
                    }
                }
                if self.risk_assessment
                else {}
            ),
            **({"confidence": self.confidence} if self.confidence is not None else {}),
            "testingStrategy": self.testing_strategy,
            "estimatedTotalFiles": self.estimated_total_files,
            "estimatedTotalLines": self.estimated_total_lines,
        }


class GenerateWorkPlanActivityOutput(BaseModel):
    run_id: str
    plan: dict[str, Any]
    model_name: str | None = None
