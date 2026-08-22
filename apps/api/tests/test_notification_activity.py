"""Tests for in-app notification Temporal activity (Task 77)."""

import uuid
from unittest.mock import AsyncMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.notifications import send_in_app_notification_activity


class MockResponse:
    def __init__(self, status_code: int = 200, json_data: dict | None = None, text: str = ""):
        self.status_code = status_code
        self._json = json_data if json_data is not None else {"success": True}
        self.text = text or str(self._json)

    def json(self):
        return self._json


def _mock_http_client(status_code: int = 200, json_data: dict | None = None):
    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = MockResponse(status_code=status_code, json_data=json_data)
    return mock_client


@pytest.mark.asyncio
async def test_send_in_app_notification_activity_success():
    """Posts the payload with X-Internal-Secret and reports 'sent' on success."""
    user_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    mock_client = _mock_http_client(
        status_code=200,
        json_data={"success": True, "deduplicated": False, "notification_id": str(uuid.uuid4())},
    )

    with patch("httpx.AsyncClient", return_value=mock_client):
        res = await send_in_app_notification_activity(
            {
                "user_id": user_id,
                "org_id": org_id,
                "type": "success",
                "title": "Repository indexed",
                "message": "Repo is ready.",
                "action_url": "/repos/abc",
            }
        )

    assert res["status"] == "sent"
    assert res["user_id"] == user_id

    mock_client.post.assert_awaited_once()
    call_url = mock_client.post.call_args[0][0]
    assert "/api/internal/notifications" in call_url
    headers = mock_client.post.call_args.kwargs["headers"]
    assert headers["X-Internal-Secret"]
    body = mock_client.post.call_args.kwargs["json"]
    assert body["user_id"] == user_id
    assert body["type"] == "success"


@pytest.mark.asyncio
async def test_send_in_app_notification_activity_deduplicated():
    """Reports 'deduplicated' when the internal API skips a duplicate alert."""
    user_id = str(uuid.uuid4())
    existing_id = str(uuid.uuid4())

    mock_client = _mock_http_client(
        status_code=200,
        json_data={"success": True, "deduplicated": True, "notification_id": existing_id},
    )

    with patch("httpx.AsyncClient", return_value=mock_client):
        res = await send_in_app_notification_activity(
            {"user_id": user_id, "org_id": None, "type": "error", "title": "Ingestion failed"}
        )

    assert res["status"] == "deduplicated"
    assert res["notification_id"] == existing_id


@pytest.mark.asyncio
async def test_send_in_app_notification_activity_resolves_org_owner_fallback():
    """Falls back to resolving the org owner's user_id from the database."""
    org_id = str(uuid.uuid4())
    owner_id = str(uuid.uuid4())

    mock_client = _mock_http_client(
        status_code=200,
        json_data={"success": True, "deduplicated": False, "notification_id": str(uuid.uuid4())},
    )

    with (
        patch("httpx.AsyncClient", return_value=mock_client),
        patch(
            "app.activities.notifications.resolve_notification_recipient",
            new=AsyncMock(return_value=owner_id),
        ) as resolver_mock,
    ):
        res = await send_in_app_notification_activity(
            {"org_id": org_id, "type": "success", "title": "Repository indexed"}
        )

    resolver_mock.assert_awaited_once_with(org_id)
    assert res["status"] == "sent"
    assert res["user_id"] == owner_id
    body = mock_client.post.call_args.kwargs["json"]
    assert body["user_id"] == owner_id


@pytest.mark.asyncio
async def test_send_in_app_notification_activity_raises_without_recipient():
    """Raises ApplicationError when no user_id is available anywhere."""
    with patch(
        "app.activities.notifications.resolve_notification_recipient",
        new=AsyncMock(return_value=None),
    ):
        with pytest.raises(ApplicationError):
            await send_in_app_notification_activity(
                {"org_id": str(uuid.uuid4()), "type": "info", "title": "Nobody home"}
            )


@pytest.mark.asyncio
async def test_send_in_app_notification_activity_raises_on_http_error():
    """Raises ApplicationError when the internal API returns a failure status."""
    mock_client = _mock_http_client(status_code=500, json_data={"error": "boom"})

    with patch("httpx.AsyncClient", return_value=mock_client):
        with pytest.raises(ApplicationError):
            await send_in_app_notification_activity(
                {"user_id": str(uuid.uuid4()), "type": "error", "title": "Failure path"}
            )
