"""Tests for in-app notification Temporal activity (Task 77)."""

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.notifications import (
    dispatch_clarification_notification_activity,
    send_in_app_notification_activity,
)

pytestmark = pytest.mark.usefixtures("internal_service_credential")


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


# =============================================================================
# Task 145: Takeover Notification & Summary Tests
# =============================================================================


def test_build_github_diff_url():
    """Constructs direct GitHub compare / diff URL."""
    from app.services.notifications import build_github_diff_url

    url = build_github_diff_url("org/repo", "main", "devorbit/run-12345678")
    assert url == "https://github.com/org/repo/compare/main...devorbit/run-12345678"

    # Fallback to main branch if empty
    url2 = build_github_diff_url("owner/project", "", "feature-branch")
    assert url2 == "https://github.com/owner/project/compare/main...feature-branch"

    # Empty repo/branch handling
    assert build_github_diff_url("", "main", "b1") == ""
    assert build_github_diff_url("org/repo", "main", "") == "https://github.com/org/repo"


def test_generate_takeover_summary_empty_commits():
    """Edge case: Empty commits before takeover -> exact phrasing."""
    from app.services.notifications import generate_takeover_summary

    # No events
    assert generate_takeover_summary([]) == "No code changes were made prior to handoff"

    # Only plan events
    events = [
        {"event_type": "plan_generated", "summary_text": "Refactor auth"},
        {"event_type": "status_changed", "summary_text": "awaiting_approval"},
    ]
    assert generate_takeover_summary(events) == "No code changes were made prior to handoff"


def test_generate_takeover_summary_modified_files_gate_b_and_test_failed():
    """Matches brief: Agent modified 3 files and successfully passed Gate B,
    but failed testing.
    """
    from app.services.notifications import generate_takeover_summary

    events = [
        {"event_type": "agent_step", "summary_text": 'write_to_file {"TargetFile": "src/auth.ts"}'},
        {
            "event_type": "agent_step",
            "summary_text": 'write_to_file {"TargetFile": "src/session.ts"}',
        },
        {
            "event_type": "agent_step",
            "summary_text": 'write_to_file {"TargetFile": "tests/auth.test.ts"}',
        },
        {
            "event_type": "gate_b_passed",
            "summary_text": "Actual diff passed No-Go Zones + Blast Radius checks",
        },
        {"event_type": "test_failed", "summary_text": "pytest failed: 1 failure"},
    ]
    summary = generate_takeover_summary(events)
    assert summary == "Agent modified 3 files and successfully passed Gate B, but failed testing"


def test_generate_takeover_summary_gate_b_passed_only():
    """Modified files and passed Gate B without testing failure."""
    from app.services.notifications import generate_takeover_summary

    events = [
        {
            "event_type": "agent_step",
            "summary_text": 'write_to_file {"TargetFile": "src/utils.ts"}',
        },
        {
            "event_type": "agent_step",
            "summary_text": 'write_to_file {"TargetFile": "src/index.ts"}',
        },
        {"event_type": "gate_b_passed", "summary_text": "Passed checks"},
    ]
    summary = generate_takeover_summary(events)
    assert summary == "Agent modified 2 files and successfully passed Gate B"


def test_generate_takeover_summary_gate_b_failed():
    """Modified files but failed Gate B."""
    from app.services.notifications import generate_takeover_summary

    events = [
        {"event_type": "agent_step", "summary_text": 'write_to_file {"TargetFile": "secrets.env"}'},
        {
            "event_type": "gate_b_rejected",
            "summary_text": "Gate B rejected: touched forbidden zone",
        },
    ]
    summary = generate_takeover_summary(events)
    assert summary == "Agent modified 1 file, but failed Gate B"


@pytest.mark.asyncio
async def test_dispatch_takeover_notification_activity():
    """Task 145: Aggregates summary, formats GitHub diff URL, and notifies maintainers."""
    from app.activities.notifications import dispatch_takeover_notification_activity

    run_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    repo_id = str(uuid.uuid4())
    maintainer1_id = str(uuid.uuid4())
    maintainer2_id = str(uuid.uuid4())

    mock_conn = AsyncMock()
    mock_conn.fetchrow.return_value = {
        "branch_name": "devorbit/run-test1234",
        "status": "human_takeover",
        "plan": {},
        "full_name": "acme/backend",
        "default_branch": "main",
    }
    mock_conn.fetch.side_effect = [
        # agent_event_logs query
        [
            {
                "event_type": "agent_step",
                "summary_text": 'write_to_file {"TargetFile": "src/app.py"}',
            },
            {"event_type": "gate_b_passed", "summary_text": "Passed gate b"},
            {"event_type": "test_failed", "summary_text": "Tests failed"},
        ],
        # org_memberships maintainers query
        [
            {"user_id": uuid.UUID(maintainer1_id)},
            {"user_id": uuid.UUID(maintainer2_id)},
        ],
    ]

    mock_pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = mock_conn
    ctx.__aexit__.return_value = False
    mock_pool.acquire.return_value = ctx

    mock_client = _mock_http_client(
        status_code=200, json_data={"success": True, "deduplicated": False}
    )

    with (
        patch("app.activities.notifications.get_db_pool", AsyncMock(return_value=mock_pool)),
        patch("httpx.AsyncClient", return_value=mock_client),
    ):
        result = await dispatch_takeover_notification_activity(
            run_id=run_id,
            org_id=org_id,
            repo_id=repo_id,
            user_id=maintainer1_id,
        )

    assert result["notified_count"] == 2
    assert maintainer1_id in result["recipients"]
    assert maintainer2_id in result["recipients"]
    assert result["branch_name"] == "devorbit/run-test1234"
    assert (
        result["action_url"]
        == "https://github.com/acme/backend/compare/main...devorbit/run-test1234"
    )
    assert (
        "Agent modified 1 file and successfully passed Gate B, but failed testing"
        in result["summary"]
    )

    # Verify HTTP calls sent to internal notifications API
    assert mock_client.post.await_count == 2
    call_args = mock_client.post.call_args_list[0]
    payload = call_args.kwargs["json"]
    assert payload["type"] == "takeover"
    assert payload["title"] == "Human Takeover Initiated"
    assert "devorbit/run-test1234" in payload["message"]
    assert (
        payload["action_url"]
        == "https://github.com/acme/backend/compare/main...devorbit/run-test1234"
    )


@pytest.mark.asyncio
async def test_dispatch_clarification_notification_assignee_user_id():
    """Task 194: delivers notification to the issue's assignee_user_id."""
    run_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    repo_id = str(uuid.uuid4())
    assignee_id = str(uuid.uuid4())

    mock_conn = AsyncMock()
    mock_conn.fetchrow.return_value = {
        "issue_id": uuid.uuid4(),
        "triggered_by_user_id": None,
        "assignee_user_id": uuid.UUID(assignee_id),
        "assignee_github_username": "testdev",
        "org_slug": "acme-corp",
    }
    mock_pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = mock_conn
    ctx.__aexit__.return_value = False
    mock_pool.acquire.return_value = ctx

    mock_client = _mock_http_client(
        status_code=200,
        json_data={"success": True, "deduplicated": False, "notification_id": "notif-123"},
    )

    with (
        patch("app.activities.notifications.get_db_pool", AsyncMock(return_value=mock_pool)),
        patch("httpx.AsyncClient", return_value=mock_client),
    ):
        result = await dispatch_clarification_notification_activity(
            run_id=run_id,
            org_id=org_id,
            repo_id=repo_id,
            question="Which database migration strategy should we use?",
        )

    assert result["status"] == "sent"
    assert result["recipient_user_id"] == assignee_id
    assert result["action_url"] == f"/dashboard/acme-corp/repos/{repo_id}/runs/{run_id}"
    assert result["notification_id"] == "notif-123"

    assert mock_client.post.await_count == 1
    call_args = mock_client.post.call_args_list[0]
    payload = call_args.kwargs["json"]
    assert payload["type"] == "clarifying_question"
    assert payload["title"] == "Agent Needs Clarification"
    assert payload["message"] == "Which database migration strategy should we use?"
    assert payload["user_id"] == assignee_id


@pytest.mark.asyncio
async def test_dispatch_clarification_notification_fallback_to_triggered_by():
    """Task 194: falls back to triggered_by_user_id when issue has no assignee."""
    run_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    repo_id = str(uuid.uuid4())
    triggered_id = str(uuid.uuid4())

    mock_conn = AsyncMock()
    mock_conn.fetchrow.return_value = {
        "issue_id": uuid.uuid4(),
        "triggered_by_user_id": uuid.UUID(triggered_id),
        "assignee_user_id": None,
        "assignee_github_username": None,
        "org_slug": "",
    }
    mock_pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = mock_conn
    ctx.__aexit__.return_value = False
    mock_pool.acquire.return_value = ctx

    mock_client = _mock_http_client(
        status_code=200,
        json_data={"success": True, "deduplicated": False, "notification_id": "notif-456"},
    )

    with (
        patch("app.activities.notifications.get_db_pool", AsyncMock(return_value=mock_pool)),
        patch("httpx.AsyncClient", return_value=mock_client),
    ):
        result = await dispatch_clarification_notification_activity(
            run_id=run_id,
            org_id=org_id,
            repo_id=repo_id,
            question="Should this be an opt-in flag?",
        )

    assert result["status"] == "sent"
    assert result["recipient_user_id"] == triggered_id
    assert result["action_url"] == f"/runs/{run_id}"


@pytest.mark.asyncio
async def test_dispatch_clarification_notification_no_recipient_skips():
    """Task 194: skips gracefully if no assignee, triggered_by, or org owner found."""
    run_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    repo_id = str(uuid.uuid4())

    mock_conn = AsyncMock()
    mock_conn.fetchrow.return_value = None
    mock_pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = mock_conn
    ctx.__aexit__.return_value = False
    mock_pool.acquire.return_value = ctx

    with (
        patch("app.activities.notifications.get_db_pool", AsyncMock(return_value=mock_pool)),
        patch(
            "app.activities.notifications.resolve_notification_recipient",
            new=AsyncMock(return_value=None),
        ),
    ):
        result = await dispatch_clarification_notification_activity(
            run_id=run_id,
            org_id=org_id,
            repo_id=repo_id,
            question="Should this be an opt-in flag?",
        )

    assert result["status"] == "skipped"
    assert result["reason"] == "no_recipient"
