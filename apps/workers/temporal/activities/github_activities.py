"""Compatibility shim re-exporting GitHub CI activities (Task 186)."""

from app.activities.github_activities import (
    ERROR_LINE_PATTERN,
    extract_ci_failure_logs_activity,
    truncate_ci_logs,
    update_ci_failure_status_activity,
)

__all__ = [
    "ERROR_LINE_PATTERN",
    "extract_ci_failure_logs_activity",
    "truncate_ci_logs",
    "update_ci_failure_status_activity",
]
