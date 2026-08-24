import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy
from temporalio.exceptions import ActivityError

with workflow.unsafe.imports_passed_through():
    from app.activities.webhook_activities import (
        check_and_deactivate_webhook_activity,
        deliver_webhook_activity,
        log_webhook_delivery_activity,
        sign_webhook_payload_activity,
    )

logger = logging.getLogger("devorbyx.workflows.webhook_dispatch")

_DELIVERY_RETRY_POLICY = RetryPolicy(
    initial_interval=timedelta(seconds=1),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=10),
    maximum_attempts=5,
)


@dataclass
class WebhookDispatchWorkflowInput:
    webhook_id: str
    org_id: str
    endpoint_url: str
    secret: str
    event_type: str
    payload: Any


@workflow.defn(name="WebhookDispatchWorkflow")
class WebhookDispatchWorkflow:
    """Temporal workflow responsible for outbound webhook delivery, retries, and logging."""

    @workflow.run
    async def run(
        self, input_data: WebhookDispatchWorkflowInput | dict[str, Any]
    ) -> dict[str, Any]:
        if isinstance(input_data, dict):
            webhook_id = input_data.get("webhook_id", "")
            org_id = input_data.get("org_id", "")
            endpoint_url = input_data.get("endpoint_url", "")
            secret = input_data.get("secret", "")
            event_type = input_data.get("event_type", "")
            payload = input_data.get("payload", {})
        else:
            webhook_id = input_data.webhook_id
            org_id = input_data.org_id
            endpoint_url = input_data.endpoint_url
            secret = input_data.secret
            event_type = input_data.event_type
            payload = input_data.payload

        workflow.logger.info(
            "Executing WebhookDispatchWorkflow for webhook %s (event: %s, url: %s)",
            webhook_id,
            event_type,
            endpoint_url,
        )

        # Step 1: Sign payload
        signing_result = await workflow.execute_activity(
            sign_webhook_payload_activity,
            {
                "secret": secret,
                "payload": payload,
                "event_type": event_type,
            },
            start_to_close_timeout=timedelta(seconds=10),
            retry_policy=RetryPolicy(maximum_attempts=3),
        )

        signature = signing_result.get("header_signature", "")
        payload_body = signing_result.get("payload_body", "")

        delivery_success = False
        status_code = None
        response_body = None
        delivery_error = None

        # Step 2: Deliver payload with retries
        try:
            delivery_result = await workflow.execute_activity(
                deliver_webhook_activity,
                {
                    "endpoint_url": endpoint_url,
                    "event_type": event_type,
                    "signature": signature,
                    "payload_body": payload_body,
                },
                start_to_close_timeout=timedelta(seconds=15),
                retry_policy=_DELIVERY_RETRY_POLICY,
            )
            delivery_success = bool(delivery_result.get("success", False))
            status_code = delivery_result.get("status_code")
            response_body = delivery_result.get("response_body")

        except ActivityError as act_err:
            delivery_error = str(act_err.cause or act_err)
            response_body = f"Delivery failed: {delivery_error}"
            workflow.logger.warning(
                "Webhook delivery failed for webhook %s to %s: %s",
                webhook_id,
                endpoint_url,
                delivery_error,
            )

        except Exception as exc:
            delivery_error = str(exc)
            response_body = f"Unexpected delivery error: {delivery_error}"
            workflow.logger.error(
                "Unexpected webhook delivery exception for webhook %s: %s",
                webhook_id,
                delivery_error,
            )

        # Step 3: Log delivery attempt
        log_result = {}
        try:
            log_result = await workflow.execute_activity(
                log_webhook_delivery_activity,
                {
                    "webhook_id": webhook_id,
                    "event_type": event_type,
                    "success": delivery_success,
                    "status_code": status_code,
                    "response_body": response_body,
                    "payload": payload,
                },
                start_to_close_timeout=timedelta(seconds=10),
                retry_policy=RetryPolicy(maximum_attempts=3),
            )
        except Exception as log_err:
            workflow.logger.error(
                "Failed to log webhook delivery for webhook %s: %s",
                webhook_id,
                log_err,
            )

        # Step 4: If delivery failed, check consecutive failures and auto-deactivate
        if not delivery_success:
            try:
                await workflow.execute_activity(
                    check_and_deactivate_webhook_activity,
                    {
                        "webhook_id": webhook_id,
                        "org_id": org_id,
                        "endpoint_url": endpoint_url,
                        "threshold": 10,
                    },
                    start_to_close_timeout=timedelta(seconds=10),
                    retry_policy=RetryPolicy(maximum_attempts=2),
                )
            except Exception as deact_err:
                workflow.logger.warning(
                    "Failed to check/deactivate failing webhook %s: %s",
                    webhook_id,
                    deact_err,
                )

        return {
            "status": "delivered" if delivery_success else "failed",
            "webhook_id": webhook_id,
            "success": delivery_success,
            "status_code": status_code,
            "delivery_id": log_result.get("delivery_id"),
            "error": delivery_error,
        }
