"""Compatibility shim re-exporting app.workflows.custom_rule_scan_workflow."""

from app.workflows.custom_rule_scan_workflow import (
    CustomRuleScanWorkflow,
    CustomRuleScanWorkflowInput,
)

__all__ = ["CustomRuleScanWorkflow", "CustomRuleScanWorkflowInput"]
