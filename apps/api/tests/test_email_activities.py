"""Tests for Email gate notification Temporal activity (Task 178)."""

import uuid
from unittest.mock import AsyncMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.email_activities import (
    send_approval_email_activity,
    send_email_gate_notification_activity,
)

pytestmark = pytest.mark.usefixtures("internal_service_credential")


class MockResponse:
    def __init__(self, status_code=200, json_data=None, text=""):
        self.status_code = status_code
        self._json = (
            json_data
            if json_data is not None
            else {"success": True, "status": "sent", "recipientCount": 2}
        )
        self.text = text or str(self._json)

    def json(self):
        return self._json


def _mock_http_client(status_code=200, json_data=None):
    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = MockResponse(status_code=status_code, json_data=json_data)
    return mock_client


def _payload():
    return {
        "org_id": str(uuid.uuid4()),
        "run_id": str(uuid.uuid4()),
        "title": "Fix memory leak in parser",
        "planSummary": "1. Add buffer pool\n2. Release buffer on exit",
        "estimatedCost": 0.045,
        "estimatedFiles": 2,
        "estimatedLines": 45,
    }


@pytest.mark.asyncio
async def test_email_activity_success():
    mock_client = _mock_http_client(
        json_data={"success": True, "status": "sent", "recipientCount": 2}
    )
    with patch("httpx.AsyncClient", return_value=mock_client):
        res = await send_email_gate_notification_activity(_payload())
    assert res["status"] == "sent"
    assert res["recipientCount"] == 2
    call_url = mock_client.post.call_args[0][0]
    assert "/api/internal/email/approval" in call_url

    sent_body = mock_client.post.call_args.kwargs["json"]
    assert sent_body["title"] == "Fix memory leak in parser"
    assert sent_body["estimatedCost"] == 0.045


@pytest.mark.asyncio
async def test_email_activity_alias_callable():
    mock_client = _mock_http_client(
        json_data={"success": True, "status": "sent", "recipientCount": 1}
    )
    with patch("httpx.AsyncClient", return_value=mock_client):
        res = await send_approval_email_activity(_payload())
    assert res["status"] == "sent"


@pytest.mark.asyncio
async def test_email_activity_skipped_passthrough():
    mock_client = _mock_http_client(
        json_data={"success": True, "status": "skipped", "reason": "no_maintainers_with_email"}
    )
    with patch("httpx.AsyncClient", return_value=mock_client):
        res = await send_email_gate_notification_activity(_payload())
    assert res == {"status": "skipped", "reason": "no_maintainers_with_email"}


@pytest.mark.asyncio
async def test_email_activity_rate_limit_retries():
    mock_client = _mock_http_client(status_code=429, json_data={"error": "rate limited"})
    with patch("httpx.AsyncClient", return_value=mock_client):
        with pytest.raises(ApplicationError, match="rate limited"):
            await send_email_gate_notification_activity(_payload())


@pytest.mark.asyncio
async def test_email_activity_server_error_retries():
    mock_client = _mock_http_client(status_code=502, json_data={"error": "bad gateway"})
    with patch("httpx.AsyncClient", return_value=mock_client):
        with pytest.raises(ApplicationError, match="HTTP 502"):
            await send_email_gate_notification_activity(_payload())


@pytest.mark.asyncio
async def test_email_activity_never_exposes_tokens_in_payload():
    mock_client = _mock_http_client(
        json_data={"success": True, "status": "sent", "recipientCount": 1}
    )
    with patch("httpx.AsyncClient", return_value=mock_client):
        await send_email_gate_notification_activity(_payload())
    body = mock_client.post.call_args.kwargs["json"]
    assert "token" not in " ".join(body.keys()).lower()
