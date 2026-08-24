import uuid

import pytest
from temporalio import activity
from temporalio.exceptions import ApplicationError
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.workflows.webhook_dispatch_workflow import (
    WebhookDispatchWorkflow,
    WebhookDispatchWorkflowInput,
)

TEST_ORG_ID = str(uuid.uuid4())
TEST_WEBHOOK_ID = str(uuid.uuid4())
TEST_URL = "https://hooks.slack.com/services/T000/B000/XYZ"
TEST_SECRET = "test_signing_secret_1234567890abcdef"


@pytest.mark.asyncio
async def test_webhook_dispatch_workflow_success():
    """Tests complete happy path of WebhookDispatchWorkflow (sign -> deliver -> log)."""

    @activity.defn(name="sign_webhook_payload_activity")
    async def _mock_sign(payload: dict) -> dict:
        return {
            "signature": "mock_sig_123",
            "header_signature": "sha256=mock_sig_123",
            "payload_body": '{"event":"guardrail.violated"}',
        }

    @activity.defn(name="deliver_webhook_activity")
    async def _mock_deliver(payload: dict) -> dict:
        assert payload["endpoint_url"] == TEST_URL
        assert payload["signature"] == "sha256=mock_sig_123"
        return {"success": True, "status_code": 200, "response_body": '{"ok":true}'}

    @activity.defn(name="log_webhook_delivery_activity")
    async def _mock_log(payload: dict) -> dict:
        assert payload["webhook_id"] == TEST_WEBHOOK_ID
        assert payload["success"] is True
        return {"delivery_id": str(uuid.uuid4()), "success": True}

    @activity.defn(name="check_and_deactivate_webhook_activity")
    async def _mock_deact(payload: dict) -> dict:
        return {"deactivated": False}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-wh-dispatch-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[WebhookDispatchWorkflow],
            activities=[_mock_sign, _mock_deliver, _mock_log, _mock_deact],
        ):
            handle = await env.client.start_workflow(
                WebhookDispatchWorkflow.run,
                WebhookDispatchWorkflowInput(
                    webhook_id=TEST_WEBHOOK_ID,
                    org_id=TEST_ORG_ID,
                    endpoint_url=TEST_URL,
                    secret=TEST_SECRET,
                    event_type="guardrail.violated",
                    payload={"rule": "no-hardcoded-keys"},
                ),
                id=f"wh-dispatch-test-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "delivered"
    assert result["success"] is True
    assert result["status_code"] == 200
    assert result["webhook_id"] == TEST_WEBHOOK_ID


@pytest.mark.asyncio
async def test_webhook_dispatch_workflow_failure_and_deactivation_check():
    """Tests failure handling and deactivation check in WebhookDispatchWorkflow."""
    deactivation_checks = []

    @activity.defn(name="sign_webhook_payload_activity")
    async def _mock_sign(payload: dict) -> dict:
        return {
            "signature": "mock_sig_123",
            "header_signature": "sha256=mock_sig_123",
            "payload_body": '{"event":"guardrail.violated"}',
        }

    @activity.defn(name="deliver_webhook_activity")
    async def _mock_deliver(payload: dict) -> dict:
        # Non-2xx 404 client error
        return {"success": False, "status_code": 404, "response_body": "Not Found"}

    @activity.defn(name="log_webhook_delivery_activity")
    async def _mock_log(payload: dict) -> dict:
        assert payload["success"] is False
        return {"delivery_id": str(uuid.uuid4()), "success": False}

    @activity.defn(name="check_and_deactivate_webhook_activity")
    async def _mock_deact(payload: dict) -> dict:
        deactivation_checks.append(payload.get("webhook_id"))
        return {"deactivated": True, "consecutive_failures": 10}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-wh-fail-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[WebhookDispatchWorkflow],
            activities=[_mock_sign, _mock_deliver, _mock_log, _mock_deact],
        ):
            handle = await env.client.start_workflow(
                WebhookDispatchWorkflow.run,
                WebhookDispatchWorkflowInput(
                    webhook_id=TEST_WEBHOOK_ID,
                    org_id=TEST_ORG_ID,
                    endpoint_url=TEST_URL,
                    secret=TEST_SECRET,
                    event_type="guardrail.violated",
                    payload={"rule": "no-hardcoded-keys"},
                ),
                id=f"wh-dispatch-fail-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "failed"
    assert result["success"] is False
    assert result["status_code"] == 404
    assert TEST_WEBHOOK_ID in deactivation_checks


@pytest.mark.asyncio
async def test_webhook_dispatch_workflow_ssrf_blocked():
    """Tests that SSRF rejection is caught, logged, and triggers check."""

    @activity.defn(name="sign_webhook_payload_activity")
    async def _mock_sign(payload: dict) -> dict:
        return {
            "signature": "mock_sig_123",
            "header_signature": "sha256=mock_sig_123",
            "payload_body": "{}",
        }

    @activity.defn(name="deliver_webhook_activity")
    async def _mock_deliver(payload: dict) -> dict:
        raise ApplicationError("SSRF Blocked: Disallowed webhook endpoint URL", non_retryable=True)

    @activity.defn(name="log_webhook_delivery_activity")
    async def _mock_log(payload: dict) -> dict:
        return {"delivery_id": str(uuid.uuid4()), "success": False}

    @activity.defn(name="check_and_deactivate_webhook_activity")
    async def _mock_deact(payload: dict) -> dict:
        return {"deactivated": False}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-wh-ssrf-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[WebhookDispatchWorkflow],
            activities=[_mock_sign, _mock_deliver, _mock_log, _mock_deact],
        ):
            handle = await env.client.start_workflow(
                WebhookDispatchWorkflow.run,
                WebhookDispatchWorkflowInput(
                    webhook_id=TEST_WEBHOOK_ID,
                    org_id=TEST_ORG_ID,
                    endpoint_url="http://127.0.0.1/hook",
                    secret=TEST_SECRET,
                    event_type="guardrail.violated",
                    payload={},
                ),
                id=f"wh-dispatch-ssrf-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "failed"
    assert result["success"] is False
    assert "SSRF Blocked" in str(result["error"])
