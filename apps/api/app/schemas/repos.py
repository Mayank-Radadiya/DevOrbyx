import re

from pydantic import BaseModel, Field, field_validator

GITHUB_REPO_PATTERN = re.compile(r"^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$")
GIT_REF_PATTERN = re.compile(r"^[a-zA-Z0-9_./@~-]+$")


class RepoCloneRequest(BaseModel):
    """Payload for initiating a shallow git clone of a repository."""

    repo_full_name: str = Field(
        ...,
        description="Full repository name in owner/repo format",
        examples=["owner/repo"],
    )
    branch: str = Field(
        default="main",
        description="Target git branch or ref",
        examples=["main"],
    )
    installation_token: str = Field(
        ...,
        description="GitHub App short-lived installation access token (ghs_...)",
        examples=["ghs_1234567890abcdefghijklmnopqrstuvwxyz"],
    )

    @field_validator("repo_full_name")
    @classmethod
    def validate_repo_name(cls, v: str) -> str:
        clean = v.strip()
        if not GITHUB_REPO_PATTERN.match(clean):
            raise ValueError("Invalid repo_full_name format. Expected 'owner/repo'.")
        return clean

    @field_validator("branch")
    @classmethod
    def validate_branch(cls, v: str) -> str:
        clean = v.strip()
        if not clean:
            return "main"
        if clean.startswith("-"):
            raise ValueError("Branch name cannot start with '-' (flag injection prevention).")
        if not GIT_REF_PATTERN.match(clean) or ".." in clean:
            raise ValueError("Invalid branch name format.")
        return clean

    @field_validator("installation_token")
    @classmethod
    def validate_token(cls, v: str) -> str:
        clean = v.strip()
        if not clean:
            raise ValueError("installation_token cannot be empty.")
        if any(c in clean for c in ("\n", "\r", "\t", " ", "@", "/", ":")):
            raise ValueError("installation_token contains invalid characters.")
        return clean


class RepoCloneResponse(BaseModel):
    """Response returned upon successful repository clone."""

    clone_path: str = Field(
        ...,
        description="Absolute path to the shallow-cloned repository directory on disk",
    )


class RepoCleanupRequest(BaseModel):
    """Payload for deleting a cloned repository directory from disk."""

    clone_path: str = Field(
        ...,
        description="Absolute path to the repository directory to delete",
    )


class RepoCleanupResponse(BaseModel):
    """Response returned upon successful cleanup of a repository clone."""

    status: str = Field(default="deleted", description="Cleanup operation status")
    clone_path: str = Field(..., description="Path of deleted clone directory")
