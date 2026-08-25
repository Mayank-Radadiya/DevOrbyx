from dataclasses import dataclass

from pydantic import BaseModel, Field


@dataclass
class DependencyScanInput:
    """Input payload for DependencyScanWorkflow."""

    repo_id: str
    org_id: str | None = None
    max_depth: int = 3
    commit_sha: str | None = None


class DependencyScanResult(BaseModel):
    """Result payload returned by DependencyScanWorkflow."""

    status: str = Field(default="completed", description="Workflow execution status")
    repo_id: str = Field(..., description="Repository UUID")
    lockfiles_found: list[str] = Field(default_factory=list, description="List of lockfile paths")
    dependencies_scanned: int = Field(default=0, description="Total unique dependencies scanned")
    vulnerabilities_detected: int = Field(default=0, description="Total vulnerabilities detected")
    vulnerabilities_resolved: int = Field(default=0, description="Total vulnerabilities resolved")
    error: str | None = Field(default=None, description="Error message if any")
