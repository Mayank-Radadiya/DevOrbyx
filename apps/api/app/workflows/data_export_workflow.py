"""Temporal Workflow for automated GDPR/CCPA User Data Export (Task 126 / Epic 21).

Triggered when a user requests an export of their platform metadata.
Orchestrates:
1. Activity 1 (Data Aggregation): Queries DB for all user-specific data.
2. Activity 2 (File Generation & Upload): Compiles export.json and uploads to S3.
3. Activity 3 (Notification): Sends notification/email with the secure download link.
"""

import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.data_export import (
        aggregate_user_data_activity,
        generate_and_upload_export_file_activity,
        notify_user_data_export_activity,
    )

logger = logging.getLogger("devorbyx.workflows.data_export")

_DEFAULT_RETRY_POLICY = RetryPolicy(
    initial_interval=timedelta(seconds=2),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=30),
    maximum_attempts=3,
)


@dataclass
class DataExportWorkflowInput:
    user_id: str
    email: str | None = None


@workflow.defn(name="DataExportWorkflow")
class DataExportWorkflow:
    """Temporal workflow orchestrating GDPR user data export and delivery."""

    @workflow.run
    async def run(self, input_data: DataExportWorkflowInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input_data, dict):
            user_id = input_data.get("user_id", "")
            email = input_data.get("email")
        else:
            user_id = input_data.user_id
            email = input_data.email

        workflow.logger.info("Starting DataExportWorkflow for user_id=%s", user_id)

        # 1. Activity 1: Data Aggregation
        aggregation_result = await workflow.execute_activity(
            aggregate_user_data_activity,
            {"user_id": user_id, "email": email},
            start_to_close_timeout=timedelta(minutes=10),
            retry_policy=_DEFAULT_RETRY_POLICY,
        )

        resolved_email = email or aggregation_result.get("email")

        # 2. Activity 2: File Generation & Upload to S3
        upload_result = await workflow.execute_activity(
            generate_and_upload_export_file_activity,
            {
                "user_id": user_id,
                "email": resolved_email,
                "data": aggregation_result.get("data", {}),
            },
            start_to_close_timeout=timedelta(minutes=10),
            retry_policy=_DEFAULT_RETRY_POLICY,
        )

        download_url = upload_result.get("download_url", "")
        expires_in_hours = upload_result.get("expires_in_hours", 24)

        # 3. Activity 3: User Notification
        notification_result = await workflow.execute_activity(
            notify_user_data_export_activity,
            {
                "user_id": user_id,
                "email": resolved_email,
                "download_url": download_url,
                "expires_in_hours": expires_in_hours,
            },
            start_to_close_timeout=timedelta(minutes=5),
            retry_policy=_DEFAULT_RETRY_POLICY,
        )

        workflow.logger.info("DataExportWorkflow completed successfully for user_id=%s", user_id)

        return {
            "status": "completed",
            "user_id": str(user_id),
            "email": resolved_email,
            "download_url": download_url,
            "expires_in_hours": expires_in_hours,
            "size_bytes": upload_result.get("size_bytes", 0),
            "notification": notification_result,
        }
