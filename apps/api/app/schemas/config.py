"""Pydantic v2 schemas for .devorbit.yml configuration.

Mirroring the TypeScript schemas in @devorbyx/shared-types, this module provides
strict validation, safe default fallbacks, and immutable data modeling for
repository-level guardrails and execution parameters.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class BlastRadiusConfig(BaseModel):
    """Operational limits for a single autonomous run."""

    model_config = ConfigDict(extra="forbid")

    max_files: int | None = Field(
        default=10,
        ge=1,
        description="Maximum number of files allowed to be modified or created in a single run.",
    )
    max_lines: int | None = Field(
        default=500,
        ge=1,
        description="Maximum line diff allowed across all modified files in a single run.",
    )

    @model_validator(mode="before")
    @classmethod
    def handle_none_and_defaults(cls, data: Any) -> Any:
        if data is None:
            return {"max_files": 10, "max_lines": 500}
        if isinstance(data, dict):
            cleaned = dict(data)
            if cleaned.get("max_files") is None:
                cleaned["max_files"] = 10
            if cleaned.get("max_lines") is None:
                cleaned["max_lines"] = 500
            return cleaned
        return data


class TestingConfig(BaseModel):
    """Sandbox verification commands executed before opening a PR."""

    __test__ = False
    model_config = ConfigDict(extra="forbid")

    test_command: str | None = Field(
        default=None,
        description="Shell command for running automated tests (e.g., 'bun test', 'pytest').",
    )
    lint_command: str | None = Field(
        default=None,
        description="Shell command for running linters (e.g., 'bun run lint', 'ruff check .').",
    )

    @model_validator(mode="before")
    @classmethod
    def handle_none(cls, data: Any) -> Any:
        if data is None:
            return {}
        return data


class ModelConfig(BaseModel):
    """LLM provider and model name overrides."""

    model_config = ConfigDict(extra="forbid")

    provider: str = Field(
        default="anthropic",
        description="LLM provider name (e.g., 'anthropic', 'openai', 'google').",
    )
    name: str = Field(
        default="claude-3-5-sonnet",
        description="Model identifier (e.g., 'claude-3-5-sonnet', 'gpt-4o').",
    )

    @model_validator(mode="before")
    @classmethod
    def handle_none(cls, data: Any) -> Any:
        if data is None:
            return {"provider": "anthropic", "name": "claude-3-5-sonnet"}
        return data

    @field_validator("provider", "name")
    @classmethod
    def validate_non_empty(cls, v: str) -> str:
        clean = v.strip()
        if not clean:
            raise ValueError("Model provider and name cannot be empty strings.")
        return clean


class DevOrbitConfig(BaseModel):
    """Root configuration model representing .devorbit.yml."""

    model_config = ConfigDict(extra="forbid")

    no_go_zones: list[str] = Field(
        default_factory=list,
        description="Glob patterns of files and directories forbidden from agent modification.",
    )
    blast_radius: BlastRadiusConfig = Field(
        default_factory=BlastRadiusConfig,
        description="Limits on file and line change volume per run.",
    )
    testing: TestingConfig = Field(
        default_factory=TestingConfig,
        description="Automated testing and linting commands for validation.",
    )
    style_guide_paths: list[str] = Field(
        default_factory=list,
        description="Paths to markdown/text style guides injected during planning.",
    )
    model: ModelConfig = Field(
        default_factory=ModelConfig,
        description="Target model provider and name overrides.",
    )
    auto_request_clarification: bool = Field(
        default=False,
        strict=True,
        description="Whether to automatically request clarification for low-quality issues.",
    )

    @model_validator(mode="before")
    @classmethod
    def handle_null_sections(cls, data: Any) -> Any:
        if data is None:
            return {}
        if not isinstance(data, dict):
            return data
        cleaned = dict(data)
        if cleaned.get("no_go_zones") is None:
            cleaned["no_go_zones"] = []
        if cleaned.get("blast_radius") is None:
            cleaned["blast_radius"] = {}
        if cleaned.get("testing") is None:
            cleaned["testing"] = {}
        if cleaned.get("style_guide_paths") is None:
            cleaned["style_guide_paths"] = []
        if cleaned.get("model") is None:
            cleaned["model"] = {}
        if cleaned.get("auto_request_clarification") is None:
            cleaned["auto_request_clarification"] = False
        return cleaned
