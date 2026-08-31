"""Compatibility shim re-exporting repo webhook ingestion workflows (Task 142)."""

from app.workflows.incremental_ingestion import (
    IncrementalIngestInput,
    IncrementalIngestWorkflow,
    start_incremental_ingestion,
)
from app.workflows.ingestion import (
    RepoIngestionInput,
    RepoIngestionWorkflow,
    start_repo_ingestion,
)

__all__ = [
    "IncrementalIngestInput",
    "IncrementalIngestWorkflow",
    "RepoIngestionInput",
    "RepoIngestionWorkflow",
    "start_incremental_ingestion",
    "start_repo_ingestion",
]
