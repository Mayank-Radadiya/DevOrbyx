"""Compatibility shim re-exporting app.workflows.docs_workflow."""

from app.workflows.docs_workflow import (
    GenerateDocsInput,
    GenerateDocsWorkflow,
    start_generate_docs_workflow,
)

__all__ = [
    "GenerateDocsInput",
    "GenerateDocsWorkflow",
    "start_generate_docs_workflow",
]
