"""Unit and Integration Tests for GDPR Data Export Workflow & Activities (Task 126)."""

import uuid
from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.exceptions import ApplicationError
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.data_export import (
    aggregate_user_data_activity,
    generate_and_upload_export_file_activity,
    generate_presigned_s3_url,
    notify_user_data_export_activity,
)
from app.workflows.data_export_workflow import (
    DataExportWorkflow,
    DataExportWorkflowInput,
)

pytestmark = pytest.mark.usefixtures("internal_service_credential")

TEST_USER_ID = str(uuid.uuid4())
TEST_EMAIL = "developer@devorbit.com"


def _mock_pool(conn: MagicMock) -> MagicMock:
    """Pool mock whose acquire() yields `conn` via async context manager."""
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    return pool


# ==============================================================================
# 1. Presigned S3 URL Generation Tests
# ==============================================================================


def test_generate_presigned_s3_url_with_credentials():
    """Generates AWS SigV4 querystrings and signature when credentials are provided."""
    url = generate_presigned_s3_url(
        bucket="test-bucket",
        key="exports/test-user/export.json",
        region="us-east-1",
        expires_in=86400,
        access_key="AKIA_TEST_KEY",
        secret_key="SECRET_TEST_KEY",
    )

    assert url.startswith(
        "https://test-bucket.s3.us-east-1.amazonaws.com/exports/test-user/export.json"
    )
    assert "X-Amz-Algorithm=AWS4-HMAC-SHA256" in url
    assert "X-Amz-Credential=AKIA_TEST_KEY" in url
    assert "X-Amz-Expires=86400" in url
    assert "X-Amz-Signature=" in url


def test_generate_presigned_s3_url_fallback_mock():
    """Generates deterministic mock signature when credentials are not configured."""
    url = generate_presigned_s3_url(
        bucket="test-bucket",
        key="exports/test-user/export.json",
        region="us-east-1",
        expires_in=86400,
        access_key=None,
        secret_key=None,
    )

    assert "X-Amz-Algorithm=AWS4-HMAC-SHA256" in url
    assert "X-Amz-Signature=" in url
    assert "X-Amz-Expires=86400" in url


def test_generate_presigned_s3_url_custom_endpoint():
    """Honors custom endpoint URL for LocalStack or MinIO."""
    url = generate_presigned_s3_url(
        bucket="test-bucket",
        key="export.json",
        endpoint_url="http://localhost:9000",
    )

    assert url.startswith("http://localhost:9000/export.json")


# ==============================================================================
# 2. Activity 1: Data Aggregation Tests
# ==============================================================================


@pytest.mark.asyncio
async def test_aggregate_user_data_activity_missing_user_id():
    """Fails fast with ApplicationError when user_id is missing."""
    with pytest.raises(ApplicationError, match="requires 'user_id'"):
        await aggregate_user_data_activity({})


@pytest.mark.asyncio
async def test_aggregate_user_data_activity_user_not_found():
    """Fails with ApplicationError when user does not exist in the database."""
    conn = MagicMock()
    conn.fetchrow = AsyncMock(return_value=None)
    pool = _mock_pool(conn)

    with patch("app.activities.data_export.get_db_pool", new=AsyncMock(return_value=pool)):
        with pytest.raises(ApplicationError, match="not found"):
            await aggregate_user_data_activity({"user_id": TEST_USER_ID})


@pytest.mark.parametrize(
    ("source", "required_clauses"),
    [
        (
            "SELECT om.id, om.org_id",
            ("om.user_id = $1 AND o.deleted_at IS NULL",),
        ),
        (
            "FROM audit_logs",
            (
                "a.actor_id = $1 AND EXISTS",
                "om.org_id = a.org_id AND om.user_id = $1 AND o.deleted_at IS NULL",
            ),
        ),
        (
            "FROM chat_sessions",
            (
                "s.user_id = $1 AND EXISTS",
                "JOIN repos r ON r.id = s.repo_id",
                "om.org_id = r.org_id AND om.user_id = $1 AND o.deleted_at IS NULL",
            ),
        ),
        (
            "FROM user_feedback",
            (
                "f.user_id = $1 AND (f.org_id IS NULL OR EXISTS",
                "om.org_id = f.org_id AND om.user_id = $1 AND o.deleted_at IS NULL",
            ),
        ),
        (
            "FROM notifications",
            (
                "n.user_id = $1 AND (n.org_id IS NULL OR EXISTS",
                "om.org_id = n.org_id AND om.user_id = $1 AND o.deleted_at IS NULL",
            ),
        ),
    ],
    ids=["memberships", "audit-metadata", "repository-chats", "feedback", "notifications"],
)
@pytest.mark.asyncio
async def test_export_queries_require_current_org_membership(
    source: str, required_clauses: tuple[str, ...]
) -> None:
    """Assert the database query authorizes each org-scoped record before exporting it."""
    user_id = uuid.UUID(TEST_USER_ID)
    conn = MagicMock()
    conn.fetchrow = AsyncMock(side_effect=[{"id": user_id, "email": TEST_EMAIL}, None])
    conn.fetch = AsyncMock(return_value=[])

    pool = _mock_pool(conn)
    with patch("app.activities.data_export.get_db_pool", new=AsyncMock(return_value=pool)):
        await aggregate_user_data_activity({"user_id": TEST_USER_ID})

    [(query, bound_user_id)] = [
        call.args for call in conn.fetch.await_args_list if source in call.args[0]
    ]
    assert bound_user_id == user_id
    normalized_query = " ".join(query.split())
    for clause in required_clauses:
        assert clause in normalized_query


@pytest.mark.asyncio
async def test_aggregate_user_data_activity_success():
    """Aggregates all user metadata across tables into compliant JSON-serializable payload."""
    user_id_uuid = uuid.UUID(TEST_USER_ID)
    session_id_uuid = uuid.uuid4()

    mock_user_row = {
        "id": user_id_uuid,
        "github_id": "123456",
        "github_username": "dev-user",
        "email": TEST_EMAIL,
        "avatar_url": "https://avatar.dev",
        "email_verified": True,
        "is_super_admin": False,
        "created_at": datetime.now(UTC),
        "updated_at": datetime.now(UTC),
    }

    mock_pref_row = {
        "email_notifications": True,
        "in_app_notifications": True,
        "notify_on_pr_review": True,
        "notify_on_issue_triage": True,
        "theme": "dark",
        "created_at": datetime.now(UTC),
        "updated_at": datetime.now(UTC),
    }

    mock_org_rows = [
        {
            "id": uuid.uuid4(),
            "org_id": uuid.uuid4(),
            "org_name": "DevOrbit Acme",
            "org_slug": "devorbit-acme",
            "role": "owner",
            "created_at": datetime.now(UTC),
        }
    ]

    mock_audit_rows = [
        {
            "id": uuid.uuid4(),
            "org_id": uuid.uuid4(),
            "action": "member.invited",
            "target_type": "user",
            "target_id": "target-123",
            "metadata": {"role": "viewer"},
            "created_at": datetime.now(UTC),
        }
    ]

    mock_session_rows = [
        {
            "id": session_id_uuid,
            "repo_id": uuid.uuid4(),
            "title": "Discussion on Architecture",
            "created_at": datetime.now(UTC),
            "updated_at": datetime.now(UTC),
        }
    ]

    mock_msg_rows = [
        {
            "id": uuid.uuid4(),
            "session_id": session_id_uuid,
            "role": "user",
            "content": "How do we scale pgvector?",
            "context_used": ["docs/architecture.md"],
            "created_at": datetime.now(UTC),
        }
    ]

    mock_feedback_rows = [
        {
            "id": uuid.uuid4(),
            "org_id": uuid.uuid4(),
            "type": "feature_request",
            "message": "Add dark mode toggle to header",
            "page_url": "/dashboard",
            "status": "new",
            "created_at": datetime.now(UTC),
        }
    ]

    mock_notif_rows = [
        {
            "id": uuid.uuid4(),
            "org_id": uuid.uuid4(),
            "type": "info",
            "title": "Welcome to DevOrbit",
            "message": "Getting started guide",
            "action_url": "/docs",
            "is_read": True,
            "created_at": datetime.now(UTC),
        }
    ]

    mock_pat_rows = [
        {
            "id": uuid.uuid4(),
            "name": "CLI Token",
            "prefix": "do_pat_abc",
            "expires_at": datetime.now(UTC),
            "last_used_at": datetime.now(UTC),
            "created_at": datetime.now(UTC),
        }
    ]

    conn = MagicMock()
    conn.fetchrow = AsyncMock(side_effect=[mock_user_row, mock_pref_row])
    conn.fetch = AsyncMock(
        side_effect=[
            mock_org_rows,
            mock_audit_rows,
            mock_session_rows,
            mock_msg_rows,
            mock_feedback_rows,
            mock_notif_rows,
            mock_pat_rows,
        ]
    )
    pool = _mock_pool(conn)

    with patch("app.activities.data_export.get_db_pool", new=AsyncMock(return_value=pool)):
        result = await aggregate_user_data_activity({"user_id": TEST_USER_ID})

    assert result["status"] == "success"
    assert result["user_id"] == TEST_USER_ID
    assert result["email"] == TEST_EMAIL
    assert result["data_size_bytes"] > 0

    data = result["data"]
    assert data["export_metadata"]["version"] == "1.0"
    assert "GDPR Article 20" in data["export_metadata"]["compliance"]
    assert data["user_profile"]["github_username"] == "dev-user"
    assert data["preferences"]["theme"] == "dark"
    assert len(data["organization_memberships"]) == 1
    assert len(data["audit_logs"]) == 1
    assert len(data["chat_sessions"]) == 1
    assert len(data["chat_sessions"][0]["messages"]) == 1
    assert len(data["user_feedback"]) == 1
    assert len(data["notifications"]) == 1
    assert len(data["personal_access_tokens"]) == 1


# ==============================================================================
# 3. Activity 2: File Generation & Upload Tests
# ==============================================================================


@pytest.mark.asyncio
async def test_generate_and_upload_export_file_activity_validation():
    """Requires user_id and data payload."""
    with pytest.raises(ApplicationError, match="requires 'user_id' and 'data'"):
        await generate_and_upload_export_file_activity({"user_id": None, "data": None})


@pytest.mark.asyncio
async def test_generate_and_upload_export_file_activity_success():
    """Compiles JSON and returns secure presigned download link."""
    payload = {
        "user_id": TEST_USER_ID,
        "email": TEST_EMAIL,
        "data": {
            "user_profile": {"id": TEST_USER_ID, "email": TEST_EMAIL},
            "chat_sessions": [],
        },
    }

    result = await generate_and_upload_export_file_activity(payload)

    assert result["status"] == "success"
    assert result["user_id"] == TEST_USER_ID
    assert result["expires_in_hours"] == 24
    assert result["size_bytes"] > 0
    assert "exports/" in result["s3_key"]
    assert "X-Amz-Algorithm=AWS4-HMAC-SHA256" in result["download_url"]


# ==============================================================================
# 4. Activity 3: Notification Tests
# ==============================================================================


@pytest.mark.asyncio
async def test_notify_user_data_export_activity_missing_fields():
    """Fails if user_id or download_url is missing."""
    with pytest.raises(ApplicationError, match="requires 'user_id' and 'download_url'"):
        await notify_user_data_export_activity({"user_id": TEST_USER_ID, "download_url": ""})


@pytest.mark.asyncio
async def test_notify_user_data_export_activity_success():
    """Dispatches in-app notification via internal endpoint."""
    mock_res = MagicMock()
    mock_res.status_code = 200
    mock_res.json.return_value = {"status": "created", "notification_id": "notif-123"}

    mock_client = AsyncMock()
    mock_client.post.return_value = mock_res
    mock_client.__aenter__.return_value = mock_client
    mock_client.__aexit__.return_value = False

    with patch("app.activities.data_export.httpx.AsyncClient", return_value=mock_client):
        result = await notify_user_data_export_activity(
            {
                "user_id": TEST_USER_ID,
                "email": TEST_EMAIL,
                "download_url": "https://devorbyx-exports.s3.amazonaws.com/test.json?sig=123",
                "expires_in_hours": 24,
            }
        )

    assert result["status"] == "success"
    assert result["user_id"] == TEST_USER_ID
    assert result["in_app_notification_sent"] is True


# ==============================================================================
# 5. Workflow Integration Test (Temporal Test Environment)
# ==============================================================================


@pytest.mark.asyncio
async def test_data_export_workflow_execution():
    """Tests complete DataExportWorkflow execution in Temporal test environment."""
    async with await WorkflowEnvironment.start_time_skipping() as env:
        async with Worker(
            env.client,
            task_queue="test-export-queue",
            workflows=[DataExportWorkflow],
            activities=[
                aggregate_user_data_activity,
                generate_and_upload_export_file_activity,
                notify_user_data_export_activity,
            ],
        ):
            # Mock DB and HTTP calls during activity execution
            conn = MagicMock()
            conn.fetchrow = AsyncMock(
                side_effect=[
                    {
                        "id": uuid.UUID(TEST_USER_ID),
                        "github_id": "12345",
                        "github_username": "testuser",
                        "email": TEST_EMAIL,
                        "avatar_url": None,
                        "email_verified": True,
                        "is_super_admin": False,
                        "created_at": datetime.now(UTC),
                        "updated_at": datetime.now(UTC),
                    },
                    None,
                ]
            )
            conn.fetch = AsyncMock(return_value=[])
            pool = _mock_pool(conn)

            mock_res = MagicMock()
            mock_res.status_code = 200
            mock_res.json.return_value = {"status": "ok"}
            mock_http = AsyncMock()
            mock_http.post.return_value = mock_res
            mock_http.__aenter__.return_value = mock_http
            mock_http.__aexit__.return_value = False

            with (
                patch("app.activities.data_export.get_db_pool", new=AsyncMock(return_value=pool)),
                patch("app.activities.data_export.httpx.AsyncClient", return_value=mock_http),
            ):
                result = await env.client.execute_workflow(
                    DataExportWorkflow.run,
                    DataExportWorkflowInput(user_id=TEST_USER_ID, email=TEST_EMAIL),
                    id=f"test-data-export-{uuid.uuid4()}",
                    task_queue="test-export-queue",
                )

            assert result["status"] == "completed"
            assert result["user_id"] == TEST_USER_ID
            assert result["email"] == TEST_EMAIL
            assert "download_url" in result
            assert result["expires_in_hours"] == 24
