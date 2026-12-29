"""Comprehensive tests for GitHub feedback publisher Temporal activities (Task 65)."""

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.issue_triage import publish_issue_triage_activity
from app.activities.pr_review import publish_pr_review_activity
from app.core.config import settings

pytestmark = pytest.mark.usefixtures("internal_service_credential")


class MockResponse:
    def __init__(self, status_code: int = 200, json_data: dict | None = None, text: str = ""):
        self.status_code = status_code
        self._json = json_data or {"success": True}
        self.text = text or str(self._json)

    def json(self):
        return self._json


@pytest.mark.asyncio
async def test_publish_issue_triage_activity_success():
    """Verify publish_issue_triage_activity posts payload with X-Internal-Secret header."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    issue_number = 42
    initial_response = "Thank you for opening this issue!"
    suggested_labels = ["bug", "auth"]
    installation_id = 98765
    repo_full_name = "devorbyx/sample-repo"

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = MockResponse(
        status_code=200,
        json_data={"success": True, "comment_id": 12345, "comment_created": True},
    )

    with patch("httpx.AsyncClient", return_value=mock_client):
        res = await publish_issue_triage_activity(
            repo_id=repo_id,
            org_id=org_id,
            issue_number=issue_number,
            initial_response=initial_response,
            suggested_labels=suggested_labels,
            installation_id=installation_id,
            repo_full_name=repo_full_name,
        )

        assert res["status"] == "published"
        assert res["repo_full_name"] == repo_full_name
        assert res["issue_number"] == issue_number
        assert res["response"]["comment_id"] == 12345

        mock_client.post.assert_awaited_once()
        call_url = mock_client.post.call_args[0][0]
        assert "/api/internal/github/issues/triage" in call_url

        call_headers = mock_client.post.call_args[1]["headers"]
        assert call_headers["X-Internal-Secret"] == settings.INTERNAL_API_SECRET
        assert call_headers["Content-Type"] == "application/json"

        call_json = mock_client.post.call_args[1]["json"]
        assert call_json["installation_id"] == installation_id
        assert call_json["repo_full_name"] == repo_full_name
        assert call_json["issue_number"] == issue_number
        assert call_json["initial_response"] == initial_response
        assert call_json["suggested_labels"] == suggested_labels


@pytest.mark.asyncio
async def test_publish_issue_triage_activity_db_fallback():
    """Verify publish_issue_triage_activity queries DB for repo_full_name
    and installation_id when missing.
    """
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    issue_number = 10

    mock_pool = MagicMock()
    mock_conn = AsyncMock()
    mock_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)
    mock_conn.fetchrow.return_value = {
        "full_name": "resolved-org/resolved-repo",
        "github_installation_id": "554433",
    }

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = MockResponse(
        status_code=200, json_data={"success": True, "comment_id": 9999}
    )

    with patch("app.activities.issue_triage.get_db_pool", AsyncMock(return_value=mock_pool)):
        with patch("httpx.AsyncClient", return_value=mock_client):
            res = await publish_issue_triage_activity(
                repo_id=repo_id,
                org_id=org_id,
                issue_number=issue_number,
                initial_response="Draft reply",
            )

            assert res["status"] == "published"
            assert res["repo_full_name"] == "resolved-org/resolved-repo"
            assert res["response"]["comment_id"] == 9999

            call_json = mock_client.post.call_args[1]["json"]
            assert call_json["installation_id"] == 554433
            assert call_json["repo_full_name"] == "resolved-org/resolved-repo"


@pytest.mark.asyncio
async def test_publish_issue_triage_activity_missing_metadata_raises_error():
    """Verify error is raised if repo/installation metadata cannot be found."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    mock_pool = MagicMock()
    mock_conn = AsyncMock()
    mock_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)
    mock_conn.fetchrow.return_value = None

    with patch("app.activities.issue_triage.get_db_pool", AsyncMock(return_value=mock_pool)):
        with pytest.raises(ApplicationError, match="missing repo_full_name"):
            await publish_issue_triage_activity(
                repo_id=repo_id,
                org_id=org_id,
                issue_number=1,
                initial_response="Reply",
            )


@pytest.mark.asyncio
async def test_publish_issue_triage_activity_http_error():
    """Verify ApplicationError is raised if Next.js internal API returns error code."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = MockResponse(
        status_code=500, text="Internal server database error"
    )

    with patch("httpx.AsyncClient", return_value=mock_client):
        with pytest.raises(ApplicationError, match="HTTP 500"):
            await publish_issue_triage_activity(
                repo_id=repo_id,
                org_id=org_id,
                issue_number=1,
                initial_response="Reply",
                installation_id=123,
                repo_full_name="owner/repo",
            )


@pytest.mark.asyncio
async def test_publish_pr_review_activity_success():
    """Verify publish_pr_review_activity posts review payload to Next.js internal API."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    pr_number = 77
    commit_sha = "abc123def456"
    repo_full_name = "octocat/Hello-World"
    summary = "Solid PR! Everything looks good."
    inline_comments = [
        {"path": "lib/util.ts", "line": 42, "body": "Add null check."},
    ]
    approval_status = "APPROVE"
    installation_id = 998877

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = MockResponse(
        status_code=200,
        json_data={
            "success": True,
            "review_id": 887766,
            "event": "APPROVE",
            "fallback_used": False,
        },
    )

    with patch("httpx.AsyncClient", return_value=mock_client):
        res = await publish_pr_review_activity(
            repo_id=repo_id,
            org_id=org_id,
            pr_number=pr_number,
            commit_sha=commit_sha,
            repo_full_name=repo_full_name,
            summary=summary,
            inline_comments=inline_comments,
            approval_status=approval_status,
            installation_id=installation_id,
        )

        assert res["status"] == "published"
        assert res["repo_full_name"] == repo_full_name
        assert res["pr_number"] == pr_number
        assert res["commit_sha"] == commit_sha
        assert res["response"]["review_id"] == 887766

        mock_client.post.assert_awaited_once()
        call_url = mock_client.post.call_args[0][0]
        assert "/api/internal/github/pulls/review" in call_url

        call_headers = mock_client.post.call_args[1]["headers"]
        assert call_headers["X-Internal-Secret"] == settings.INTERNAL_API_SECRET

        call_json = mock_client.post.call_args[1]["json"]
        assert call_json["installation_id"] == installation_id
        assert call_json["repo_full_name"] == repo_full_name
        assert call_json["pr_number"] == pr_number
        assert call_json["commit_sha"] == commit_sha
        assert call_json["summary"] == summary
        assert call_json["inline_comments"] == inline_comments
        assert call_json["approval_status"] == approval_status


@pytest.mark.asyncio
async def test_publish_pr_review_activity_db_fallback():
    """Verify publish_pr_review_activity resolves installation_id from DB when omitted."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    mock_pool = MagicMock()
    mock_conn = AsyncMock()
    mock_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)
    mock_conn.fetchrow.return_value = {
        "full_name": "resolved-org/resolved-repo",
        "github_installation_id": "443322",
    }

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = MockResponse(
        status_code=200, json_data={"success": True, "review_id": 112233}
    )

    with patch("app.activities.pr_review.get_db_pool", AsyncMock(return_value=mock_pool)):
        with patch("httpx.AsyncClient", return_value=mock_client):
            res = await publish_pr_review_activity(
                repo_id=repo_id,
                org_id=org_id,
                pr_number=5,
                commit_sha="sha_test",
                repo_full_name="",
                summary="LGTM",
            )

            assert res["status"] == "published"
            assert res["repo_full_name"] == "resolved-org/resolved-repo"
            assert res["response"]["review_id"] == 112233


@pytest.mark.asyncio
async def test_publish_pr_review_activity_http_error():
    """Verify ApplicationError is raised if Next.js internal API returns error code."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = MockResponse(status_code=422, text="Unprocessable entity")

    with patch("httpx.AsyncClient", return_value=mock_client):
        with pytest.raises(ApplicationError, match="HTTP 422"):
            await publish_pr_review_activity(
                repo_id=repo_id,
                org_id=org_id,
                pr_number=1,
                commit_sha="sha1",
                repo_full_name="owner/repo",
                summary="Review summary",
                installation_id=123,
            )
