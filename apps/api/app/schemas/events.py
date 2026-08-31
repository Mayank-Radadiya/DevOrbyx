"""Pydantic schemas and event type definitions for agent_event_logs (Task 142).

Defines the canonical event types and payload models used across the system event
stream, Redis pub/sub, SSE relay, and database audit logs.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field


class AgentEventType(StrEnum):
    """Canonical event types for the agent_event_logs audit stream."""

    # Configuration synchronization events (Task 142)
    CONFIG_UPDATED = "config_updated"
    CONFIG_INVALID_WARNING = "config_invalid_warning"
    CONFIG_DELETED = "config_deleted"

    # Ingestion events (Task 56 / Task 57)
    REPO_INDEX_STARTED = "repo_index_started"
    REPO_INDEX_COMPLETED = "repo_index_completed"
    REPO_INDEX_FAILED = "repo_index_failed"
    REPO_INCREMENTAL_INDEX_STARTED = "repo_incremental_index_started"
    REPO_INCREMENTAL_INDEX_COMPLETED = "repo_incremental_index_completed"
    REPO_INCREMENTAL_INDEX_FAILED = "repo_incremental_index_failed"

    # Run execution lifecycle events
    AGENT_STEP = "agent_step"
    AGENT_LOOP_COMPLETED = "agent_loop_completed"
    SANDBOX_PROVISIONED = "sandbox_provisioned"
    SANDBOX_TEARDOWN = "sandbox_teardown"
    STATUS_CHANGED = "status_changed"

    # Planning and Gate evaluation events
    PLAN_GENERATED = "plan_generated"
    PLAN_REGENERATED = "plan_regenerated"
    GATE_A_REJECTED = "gate_a_rejected"
    GATE_B_REJECTED = "gate_b_rejected"

    # Verification and Publishing events
    TESTS_RUN = "tests_run"
    PR_CREATED = "pr_created"
    PR_SKIPPED = "pr_skipped"


class AgentEventLogBase(BaseModel):
    """Base schema for an agent event log record."""

    model_config = ConfigDict(from_attributes=True)

    event_type: str = Field(..., description="Canonical event type string.")
    summary_text: str = Field(..., max_length=500, description="Human-readable event summary.")
    run_id: uuid.UUID | None = Field(default=None, description="Optional associated run UUID.")
    org_id: uuid.UUID | None = Field(default=None, description="Optional organization UUID.")
    repo_id: uuid.UUID | None = Field(default=None, description="Optional repository UUID.")
    actor_id: uuid.UUID | None = Field(default=None, description="Optional triggering user UUID.")
    cost_delta: Decimal = Field(default=Decimal("0"), description="Cost delta for token tracking.")


class AgentEventLogCreate(AgentEventLogBase):
    """Schema for inserting a new agent event log row."""

    pass


class AgentEventLogResponse(AgentEventLogBase):
    """Schema for serialized agent event log responses."""

    id: uuid.UUID = Field(..., description="Unique event UUID.")
    timestamp: datetime = Field(..., description="UTC timestamp of event creation.")


class ConfigChangeEvent(BaseModel):
    """Structured payload for successful .devorbit.yml synchronization events."""

    repo_id: str = Field(..., description="Repository UUID.")
    org_id: str | None = Field(default=None, description="Organization UUID.")
    no_go_zones_count: int = Field(..., description="Number of active No-Go Zone patterns.")
    max_files_changed: int = Field(..., description="Configured max files blast radius limit.")
    max_lines_changed: int = Field(..., description="Configured max lines blast radius limit.")
    test_command: str | None = Field(default=None, description="Configured test command.")
    lint_command: str | None = Field(default=None, description="Configured lint command.")
    model_provider: str | None = Field(default=None, description="Configured LLM provider.")
    model_name: str | None = Field(default=None, description="Configured LLM model name.")


class ConfigInvalidWarningEvent(BaseModel):
    """Structured payload for invalid .devorbit.yml warning events."""

    repo_id: str = Field(..., description="Repository UUID.")
    org_id: str | None = Field(default=None, description="Organization UUID.")
    error_message: str = Field(..., description="Detailed configuration error message.")
    preserved_source: str = Field(
        default="db_cache",
        description="Source of the retained guardrail configuration.",
    )
