import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio import activity
from temporalio.exceptions import ApplicationError
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.audit_streaming import (
    deactivate_audit_destination_activity,
    format_siem_payload,
    stream_audit_log_activity,
)
from app.core.config import settings
from app.core.encryption import encrypt
from app.workflows.audit_streaming_workflow import (
    AuditStreamingWorkflow,
    AuditStreamingWorkflowInput,
)

TEST_ORG_ID = str(uuid.uuid4())
TEST_DEST_ID = str(uuid.uuid4())
TEST_LOG_ID = str(uuid.uuid4())


@pytest.fixture(autouse=True)
def audit_encryption_key(monkeypatch: pytest.MonkeyPatch) -> None:
    key = "configured-test-audit-encryption-key"
    monkeypatch.setenv("ENCRYPTION_KEY", key)
    monkeypatch.setattr(settings, "ENCRYPTION_KEY", key)


def test_format_siem_payload_datadog():
    headers, body = format_siem_payload(
        provider="datadog",
        token="test_dd_api_key",
        org_id=TEST_ORG_ID,
        log_id=TEST_LOG_ID,
        action="member.invited",
        target_type="user",
        target_id="user-123",
        actor_id="actor-456",
        metadata={"email": "test@example.com"},
        created_at="2026-02-01T12:00:00Z",
    )

    assert headers["DD-API-KEY"] == "test_dd_api_key"
    assert headers["Content-Type"] == "application/json"
    assert body["ddsource"] == "devorbit"
    assert f"org_id:{TEST_ORG_ID}" in body["ddtags"]
    assert body["audit_log"]["action"] == "member.invited"
    assert body["audit_log"]["target_type"] == "user"


def test_format_siem_payload_splunk():
    headers, body = format_siem_payload(
        provider="splunk",
        token="test_splunk_hec_token",
        org_id=TEST_ORG_ID,
        log_id=TEST_LOG_ID,
        action="billing.plan_changed",
        target_type="organization",
        target_id=TEST_ORG_ID,
        actor_id=None,
        metadata={"plan": "enterprise"},
        created_at="2026-02-01T12:00:00Z",
    )

    assert headers["Authorization"] == "Splunk test_splunk_hec_token"
    assert headers["Content-Type"] == "application/json"
    assert body["sourcetype"] == "_json"
    assert body["event"]["action"] == "billing.plan_changed"
    assert body["event"]["org_id"] == TEST_ORG_ID


def test_format_siem_payload_custom_webhook():
    headers, body = format_siem_payload(
        provider="custom_webhook",
        token="test_bearer_token",
        org_id=TEST_ORG_ID,
        log_id=TEST_LOG_ID,
        action="repo.synced",
        target_type="repo",
        target_id="repo-999",
        actor_id="actor-111",
        metadata={},
        created_at="2026-02-01T12:00:00Z",
    )

    assert headers["Authorization"] == "Bearer test_bearer_token"
    assert headers["Content-Type"] == "application/json"
    assert body["event"] == "audit_log.created"
    assert body["action"] == "repo.synced"


@pytest.mark.asyncio
async def test_stream_audit_log_activity_success():
    encrypted_token = encrypt("raw_siem_token_123")
    mock_row = {
        "id": uuid.UUID(TEST_DEST_ID),
        "org_id": uuid.UUID(TEST_ORG_ID),
        "provider": "datadog",
        "endpoint_url": "https://http-intake.logs.datadoghq.com/api/v2/logs",
        "auth_token": encrypted_token,
        "is_active": True,
    }

    mock_conn = AsyncMock()
    mock_conn.fetchrow.return_value = mock_row

    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    mock_response = MagicMock(status_code=202)

    with (
        patch("app.activities.audit_streaming.get_db_pool", return_value=mock_pool),
        patch(
            "httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_response
        ) as mock_post,
    ):
        result = await stream_audit_log_activity(
            {
                "destination_id": TEST_DEST_ID,
                "org_id": TEST_ORG_ID,
                "log_id": TEST_LOG_ID,
                "action": "pat.created",
                "target_type": "pat",
                "metadata": {},
                "created_at": "2026-02-01T12:00:00Z",
            }
        )

        assert result["status"] == "delivered"
        assert result["status_code"] == 202
        assert mock_post.called
        call_kwargs = mock_post.call_args.kwargs
        assert call_kwargs["headers"]["DD-API-KEY"] == "raw_siem_token_123"


@pytest.mark.asyncio
async def test_stream_audit_log_activity_skips_inactive():
    mock_row = {
        "id": uuid.UUID(TEST_DEST_ID),
        "org_id": uuid.UUID(TEST_ORG_ID),
        "provider": "datadog",
        "endpoint_url": "https://http-intake.logs.datadoghq.com/api/v2/logs",
        "auth_token": "some_token",
        "is_active": False,
    }

    mock_conn = AsyncMock()
    mock_conn.fetchrow.return_value = mock_row
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    with patch("app.activities.audit_streaming.get_db_pool", return_value=mock_pool):
        result = await stream_audit_log_activity(
            {
                "destination_id": TEST_DEST_ID,
                "org_id": TEST_ORG_ID,
                "log_id": TEST_LOG_ID,
                "action": "pat.created",
                "target_type": "pat",
            }
        )

        assert result["status"] == "skipped"
        assert result["reason"] == "inactive"


@pytest.mark.asyncio
async def test_stream_audit_log_activity_raises_non_retryable_on_401():
    encrypted_token = encrypt("invalid_token")
    mock_row = {
        "id": uuid.UUID(TEST_DEST_ID),
        "org_id": uuid.UUID(TEST_ORG_ID),
        "provider": "splunk",
        "endpoint_url": "https://splunk-hec.example.com/services/collector",
        "auth_token": encrypted_token,
        "is_active": True,
    }

    mock_conn = AsyncMock()
    mock_conn.fetchrow.return_value = mock_row
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    mock_response = MagicMock(status_code=401, text="Invalid token")

    with (
        patch("app.activities.audit_streaming.get_db_pool", return_value=mock_pool),
        patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_response),
    ):
        with pytest.raises(ApplicationError) as exc_info:
            await stream_audit_log_activity(
                {
                    "destination_id": TEST_DEST_ID,
                    "org_id": TEST_ORG_ID,
                    "log_id": TEST_LOG_ID,
                    "action": "pat.created",
                    "target_type": "pat",
                }
            )

        assert exc_info.value.non_retryable is True
        assert "authentication failed" in str(exc_info.value)


@pytest.mark.asyncio
async def test_deactivate_audit_destination_activity():
    mock_conn = AsyncMock()
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    with patch("app.activities.audit_streaming.get_db_pool", return_value=mock_pool):
        result = await deactivate_audit_destination_activity(
            {"destination_id": TEST_DEST_ID, "reason": "Auth rejected (401)"}
        )

        assert result["status"] == "deactivated"
        assert result["destination_id"] == TEST_DEST_ID
        assert mock_conn.execute.called
        assert "is_active = FALSE" in mock_conn.execute.call_args[0][0]


@pytest.mark.asyncio
async def test_audit_streaming_workflow_success():
    @activity.defn(name="stream_audit_log_activity")
    async def _mock_stream(payload: dict) -> dict:
        return {"status": "delivered", "status_code": 200}

    @activity.defn(name="deactivate_audit_destination_activity")
    async def _mock_deactivate(payload: dict) -> dict:
        return {"status": "deactivated"}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-audit-stream-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[AuditStreamingWorkflow],
            activities=[_mock_stream, _mock_deactivate],
        ):
            handle = await env.client.start_workflow(
                AuditStreamingWorkflow.run,
                AuditStreamingWorkflowInput(
                    org_id=TEST_ORG_ID,
                    destination_id=TEST_DEST_ID,
                    log_id=TEST_LOG_ID,
                    action="role_change",
                    target_type="user",
                ),
                id=f"audit-stream-test-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "success"
    assert result["result"]["status"] == "delivered"


@pytest.mark.asyncio
async def test_audit_streaming_workflow_deactivates_on_auth_failure():
    deactivated_destinations: list[str] = []

    @activity.defn(name="stream_audit_log_activity")
    async def _mock_stream_fail(payload: dict) -> dict:
        raise ApplicationError("SIEM endpoint authentication failed (HTTP 401)", non_retryable=True)

    @activity.defn(name="deactivate_audit_destination_activity")
    async def _mock_deactivate(payload: dict) -> dict:
        deactivated_destinations.append(payload.get("destination_id", ""))
        return {"status": "deactivated"}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-audit-stream-fail-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[AuditStreamingWorkflow],
            activities=[_mock_stream_fail, _mock_deactivate],
        ):
            handle = await env.client.start_workflow(
                AuditStreamingWorkflow.run,
                AuditStreamingWorkflowInput(
                    org_id=TEST_ORG_ID,
                    destination_id=TEST_DEST_ID,
                    log_id=TEST_LOG_ID,
                    action="role_change",
                    target_type="user",
                ),
                id=f"audit-stream-fail-test-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "failed_and_deactivated"
    assert result["destination_id"] == TEST_DEST_ID
    assert TEST_DEST_ID in deactivated_destinations
