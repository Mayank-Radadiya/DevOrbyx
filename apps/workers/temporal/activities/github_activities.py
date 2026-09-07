"""Compatibility shim re-exporting GitHub CI activities (Task 186)."""

from app.activities.github_activities import (
    CLARIFICATION_MARKER,
    ERROR_LINE_PATTERN,
    extract_ci_failure_logs_activity,
    format_clarification_comment,
    get_repo_config_activity,
    post_issue_clarification_comment_activity,
    truncate_ci_logs,
    update_ci_failure_status_activity,
)

__all__ = [
    "CLARIFICATION_MARKER",
    "ERROR_LINE_PATTERN",
    "extract_ci_failure_logs_activity",
    "format_clarification_comment",
    "get_repo_config_activity",
    "post_issue_clarification_comment_activity",
    "truncate_ci_logs",
    "update_ci_failure_status_activity",
]
