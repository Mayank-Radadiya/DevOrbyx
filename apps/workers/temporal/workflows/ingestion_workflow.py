"""Compatibility shim re-exporting app.workflows.ingestion_workflow (Task 172)."""

from app.workflows.ingestion_workflow import (
    RepositoryIngestionInput,
    RepositoryIngestionWorkflow,
)

__all__ = [
    "RepositoryIngestionInput",
    "RepositoryIngestionWorkflow",
]
