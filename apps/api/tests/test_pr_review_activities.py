import json
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.pr_review import (
    fetch_pr_diff_activity,
    generate_ai_review_activity,
    publish_pr_review_activity,
)
from app.schemas.pr_review import ApprovalStatus

pytestmark = pytest.mark.usefixtures("internal_service_credential")


@pytest.mark.asyncio
async def test_fetch_pr_diff_activity_success():
    """Verify fetch_pr_diff_activity calls GitHub API with diff Accept header."""
    repo_id = str(uuid.uuid4())

    repo_full_name = "devorbyx/sample-repo"
    pr_number = 42

    sample_diff = """diff --git a/app.py b/app.py
--- a/app.py
+++ b/app.py
@@ -1,1 +1,2 @@
+print('hello world')
"""

    class MockResponse:
        status_code = 200
        text = sample_diff

        def json(self):
            return {}

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.get.return_value = MockResponse()

    with patch(
        "app.activities.pr_review.get_installation_access_token",
        AsyncMock(return_value="ghs_mocktoken123"),
    ):
        with patch("httpx.AsyncClient", return_value=mock_client):
            res = await fetch_pr_diff_activity(
                repo_id=repo_id,
                repo_full_name=repo_full_name,
                pr_number=pr_number,
                installation_id=12345,
            )

            assert "app.py" in res["diff"]
            assert res["is_truncated"] is False
            assert res["files_changed"] == ["app.py"]

            mock_client.get.assert_awaited_once()
            call_url = mock_client.get.call_args[0][0]
            assert f"https://api.github.com/repos/{repo_full_name}/pulls/{pr_number}" == call_url
            call_headers = mock_client.get.call_args[1]["headers"]
            assert call_headers["Accept"] == "application/vnd.github.v3.diff"
            assert call_headers["Authorization"] == "Bearer ghs_mocktoken123"


@pytest.mark.asyncio
async def test_fetch_pr_diff_activity_github_error():
    """Verify fetch_pr_diff_activity raises ApplicationError on non-200 GitHub response."""
    repo_id = str(uuid.uuid4())

    class MockResponse:
        status_code = 404
        text = "Not Found"

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.get.return_value = MockResponse()

    with patch(
        "app.activities.pr_review.get_installation_access_token", AsyncMock(return_value="")
    ):
        with patch("httpx.AsyncClient", return_value=mock_client):
            with pytest.raises(ApplicationError, match="GitHub API.*404"):
                await fetch_pr_diff_activity(
                    repo_id=repo_id,
                    repo_full_name="devorbyx/sample",
                    pr_number=999,
                )


@pytest.mark.asyncio
async def test_generate_ai_review_activity_success():
    """Verify generate_ai_review_activity sends prompt to LiteLLM and parses output."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    llm_output = {
        "summary": "High quality PR implementing user auth.",
        "guardrail_violations": [],
        "inline_comments": [
            {
                "file_path": "src/auth.ts",
                "line_number": 10,
                "comment": "Nice clean auth implementation.",
            }
        ],
        "approval_status": "APPROVE",
    }

    class MockResponse:
        status_code = 200
        text = json.dumps(llm_output)

        def json(self):
            return {
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(llm_output),
                        }
                    }
                ]
            }

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = MockResponse()

    with patch(
        "app.activities.pr_review.build_system_prompt", AsyncMock(return_value="System Prompt")
    ):
        with patch("httpx.AsyncClient", return_value=mock_client):
            res = await generate_ai_review_activity(
                repo_id=repo_id,
                org_id=org_id,
                pr_number=10,
                pr_title="feat: auth",
                pr_body="auth description",
                diff_text="diff --git a/src/auth.ts b/src/auth.ts\n+ // code",
            )

            assert res["summary"] == "High quality PR implementing user auth."
            assert res["approval_status"] == ApprovalStatus.APPROVE
            assert len(res["inline_comments"]) == 1
            assert res["inline_comments"][0]["file_path"] == "src/auth.ts"


@pytest.mark.asyncio
async def test_generate_ai_review_activity_context_length_error_graceful_fallback():
    """Verify context length errors return graceful COMMENT verdict with standard warning."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    class MockResponse:
        status_code = 400
        text = json.dumps(
            {"error": {"message": "context_length_exceeded: maximum context length is 128000"}}
        )

        def json(self):
            return {
                "error": {"message": "context_length_exceeded: maximum context length is 128000"}
            }

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = MockResponse()

    with patch(
        "app.activities.pr_review.build_system_prompt", AsyncMock(return_value="System Prompt")
    ):
        with patch("httpx.AsyncClient", return_value=mock_client):
            res = await generate_ai_review_activity(
                repo_id=repo_id,
                org_id=org_id,
                pr_number=10,
                pr_title="feat: huge changes",
                pr_body="massive diff",
                diff_text="diff --git a/huge.ts b/huge.ts\n+ massive changes",
            )

            assert res["approval_status"] == ApprovalStatus.COMMENT
            expected_msg = (
                "This PR is too large for automated AI review. "
                "Please break it down into smaller PRs."
            )
            assert expected_msg in res["summary"]


@pytest.mark.asyncio
async def test_publish_pr_review_activity_persists_verdict():
    """Verify publish_pr_review_activity persists verdict + summary into pr_reviews."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    commit_sha = "a" * 40

    class MockResponse:
        status_code = 200
        text = "{}"

        def json(self):
            return {"review_id": 777}

    mock_http = AsyncMock()
    mock_http.__aenter__.return_value = mock_http
    mock_http.post.return_value = MockResponse()

    mock_conn = AsyncMock()
    acquire_cm = AsyncMock()
    acquire_cm.__aenter__.return_value = mock_conn
    mock_pool = MagicMock()
    mock_pool.acquire.return_value = acquire_cm

    with patch("app.activities.pr_review.get_db_pool", AsyncMock(return_value=mock_pool)):
        with patch("httpx.AsyncClient", return_value=mock_http):
            res = await publish_pr_review_activity(
                repo_id=repo_id,
                org_id=org_id,
                pr_number=5,
                commit_sha=commit_sha,
                repo_full_name="devorbyx/sample",
                summary="Looks good overall.",
                inline_comments=[{"path": "app.py", "line": 3, "body": "Fix this"}],
                approval_status="APPROVE",
                installation_id=12345,
            )

    assert res["status"] == "published"
    mock_conn.execute.assert_awaited_once()
    sql = mock_conn.execute.call_args[0][0]
    assert "INSERT INTO pr_reviews" in sql
    assert "ON CONFLICT (repo_id, pr_number, head_sha) DO UPDATE" in sql
    args = mock_conn.execute.call_args[0][1:]
    assert args[0] == uuid.UUID(org_id)
    assert args[1] == uuid.UUID(repo_id)
    assert args[2] == 5
    assert args[3] == commit_sha
    assert args[4] == "APPROVE"
    assert args[5] == "Looks good overall."
    assert args[6] == 1


@pytest.mark.asyncio
async def test_publish_pr_review_activity_persistence_failure_is_non_fatal():
    """Verify a pr_reviews persistence failure does not block GitHub publishing."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    class MockResponse:
        status_code = 200
        text = "{}"

        def json(self):
            return {"review_id": 778}

    mock_http = AsyncMock()
    mock_http.__aenter__.return_value = mock_http
    mock_http.post.return_value = MockResponse()

    mock_pool = AsyncMock()
    mock_pool.acquire.side_effect = RuntimeError("db down")

    with patch("app.activities.pr_review.get_db_pool", AsyncMock(return_value=mock_pool)):
        with patch("httpx.AsyncClient", return_value=mock_http):
            res = await publish_pr_review_activity(
                repo_id=repo_id,
                org_id=org_id,
                pr_number=6,
                commit_sha="b" * 40,
                repo_full_name="devorbyx/sample",
                summary="Review body.",
                approval_status="COMMENT",
                installation_id=12345,
            )

    assert res["status"] == "published"
