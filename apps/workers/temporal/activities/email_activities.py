"""Compatibility shim re-exporting email approval activities (Task 178)."""

from app.activities.email_activities import (
    send_approval_email_activity,
    send_email_gate_notification_activity,
)

__all__ = [
    "send_approval_email_activity",
    "send_email_gate_notification_activity",
]
