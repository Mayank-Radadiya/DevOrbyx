"""Tests for Slack gate notification Temporal activity (Task 165)."""

import uuid
from unittest.mock import AsyncMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.slack_notifications import send_slack_gate_notification_activity

pytestmark = pytest.mark.usefixtures("internal_service_credential")


class MockResponse:
    def __init__(self, status_code=200, json_data=None, text=""):
        self.status_code = status_code
        self._json = json_data if json_data is not None else {"success": True, "status": "sent"}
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
        "kind": "gate_a",
        "title": "Fix billing",
        "planSummary": "short plan",
    }


@pytest.mark.asyncio
async def test_slack_activity_success():
    mock_client = _mock_http_client(json_data={"success": True, "status": "sent"})
    with patch("httpx.AsyncClient", return_value=mock_client):
        res = await send_slack_gate_notification_activity(_payload())
    assert res["status"] == "sent"
    call_url = mock_client.post.call_args[0][0]
    assert "/api/internal/slack/dispatch" in call_url


@pytest.mark.asyncio
async def test_slack_activity_skipped_passthrough():
    mock_client = _mock_http_client(
        json_data={"success": True, "status": "skipped", "reason": "slack_not_installed"}
    )
    with patch("httpx.AsyncClient", return_value=mock_client):
        res = await send_slack_gate_notification_activity(_payload())
    assert res == {"status": "skipped", "reason": "slack_not_installed"}


@pytest.mark.asyncio
async def test_slack_activity_rate_limit_retries():
    mock_client = _mock_http_client(status_code=429, json_data={"error": "rate limited"})
    with patch("httpx.AsyncClient", return_value=mock_client):
        with pytest.raises(ApplicationError, match="rate limited"):
            await send_slack_gate_notification_activity(_payload())


@pytest.mark.asyncio
async def test_slack_activity_never_sends_token():
    mock_client = _mock_http_client(json_data={"success": True, "status": "sent"})
    with patch("httpx.AsyncClient", return_value=mock_client):
        await send_slack_gate_notification_activity(_payload())
    body = mock_client.post.call_args.kwargs["json"]
    assert "token" not in " ".join(body.keys()).lower()
    assert "xoxb" not in str(body).lower()
