"""Compatibility shim re-exporting RunWorkflow (Task 143)."""

from app.workflows.run_workflow import (
    RunWorkflow,
    start_run_workflow,
)

__all__ = [
    "RunWorkflow",
    "start_run_workflow",
]
