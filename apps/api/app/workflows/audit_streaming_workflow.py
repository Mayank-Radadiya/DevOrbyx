import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy
from temporalio.exceptions import ActivityError

with workflow.unsafe.imports_passed_through():
    from app.activities.audit_streaming import (
        deactivate_audit_destination_activity,
        stream_audit_log_activity,
    )

logger = logging.getLogger("devorbyx.workflows.audit_streaming")

_STREAMING_RETRY_POLICY = RetryPolicy(
    initial_interval=timedelta(seconds=1),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=5),
    maximum_attempts=3,
)


@dataclass
class AuditStreamingWorkflowInput:
    org_id: str
    destination_id: str
    log_id: str
    action: str
    target_type: str
    target_id: str | None = None
    actor_id: str | None = None
    metadata: dict[str, Any] | None = None
    created_at: str | None = None


@workflow.defn(name="AuditStreamingWorkflow")
class AuditStreamingWorkflow:
    """Temporal workflow that orchestrates real-time SIEM audit log forwarding.

    Delivers log payloads to customer HTTP endpoints (Datadog, Splunk, custom webhooks).
    Automatically retries on transient errors and disables destinations on auth failure (401/403)
    or exhausted retry attempts.
    """

    @workflow.run
    async def run(self, input_data: AuditStreamingWorkflowInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input_data, dict):
            payload = input_data
            dest_id = input_data.get("destination_id", "")
        else:
            payload = {
                "org_id": input_data.org_id,
                "destination_id": input_data.destination_id,
                "log_id": input_data.log_id,
                "action": input_data.action,
                "target_type": input_data.target_type,
                "target_id": input_data.target_id,
                "actor_id": input_data.actor_id,
                "metadata": input_data.metadata,
                "created_at": input_data.created_at,
            }
            dest_id = input_data.destination_id

        workflow.logger.info("Executing AuditStreamingWorkflow for destination %s", dest_id)

        try:
            result = await workflow.execute_activity(
                stream_audit_log_activity,
                payload,
                start_to_close_timeout=timedelta(seconds=10),
                retry_policy=_STREAMING_RETRY_POLICY,
            )
            return {"status": "success", "result": result}

        except ActivityError as act_err:
            error_message = str(act_err.cause or act_err)
            workflow.logger.warning(
                "AuditStreamingWorkflow delivery failed permanently for destination %s: %s. "
                "Deactivating destination.",
                dest_id,
                error_message,
            )

            try:
                await workflow.execute_activity(
                    deactivate_audit_destination_activity,
                    {
                        "destination_id": dest_id,
                        "reason": (
                            f"Automated deactivation following delivery failure: "
                            f"{error_message[:200]}"
                        ),
                    },
                    start_to_close_timeout=timedelta(seconds=10),
                    retry_policy=RetryPolicy(maximum_attempts=2),
                )
            except Exception as deact_err:
                workflow.logger.error(
                    "Failed to execute deactivate_audit_destination_activity for %s: %s",
                    dest_id,
                    deact_err,
                )

            return {
                "status": "failed_and_deactivated",
                "destination_id": dest_id,
                "error": error_message,
            }

        except Exception as exc:
            error_message = str(exc)
            workflow.logger.error(
                "Unexpected error in AuditStreamingWorkflow for destination %s: %s",
                dest_id,
                error_message,
            )

            try:
                await workflow.execute_activity(
                    deactivate_audit_destination_activity,
                    {
                        "destination_id": dest_id,
                        "reason": f"Unexpected workflow failure: {error_message[:200]}",
                    },
                    start_to_close_timeout=timedelta(seconds=10),
                    retry_policy=RetryPolicy(maximum_attempts=2),
                )
            except Exception:
                pass

            return {
                "status": "failed_and_deactivated",
                "destination_id": dest_id,
                "error": error_message,
            }
