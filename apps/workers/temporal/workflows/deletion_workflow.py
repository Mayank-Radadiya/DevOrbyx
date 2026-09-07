"""Compatibility shim re-exporting OrganizationDeletionWorkflow (Task 182)."""

from app.workflows.deletion_workflow import OrganizationDeletionWorkflow

__all__ = ["OrganizationDeletionWorkflow"]
