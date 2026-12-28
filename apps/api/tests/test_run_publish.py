"""Unit tests for the PR-creation activity (Task 99)."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.run_publish import create_pr_activity
from app.services.sandbox.base import ExecResult

pytestmark = pytest.mark.usefixtures("internal_service_credential")

RUN_ID = "11111111-1111-1111-1111-111111111111"
REPO_ID = "22222222-2222-2222-2222-222222222222"


def _mock_pool(row):
    conn = AsyncMock()
    conn.fetchrow.return_value = row
    conn.execute = AsyncMock(return_value="UPDATE 1")
    ctx = MagicMock()
    ctx.__aenter__ = AsyncMock(return_value=conn)
    ctx.__aexit__ = AsyncMock(return_value=False)
    pool = MagicMock()
    pool.acquire.return_value = ctx
    return pool


def _row(**overrides):
    base = {
        "sandbox_id": None,
        "branch_name": "devorbit/run-x",
        "github_repo_id": None,
        "full_name": "org-a/repo-1",
        "default_branch": "main",
        "github_installation_id": None,
    }
    base.update(overrides)
    return base


def _http_response(payload: dict, status: int = 200):
    resp = MagicMock()
    resp.status_code = status
    resp.json.return_value = payload
    resp.text = str(payload)
    return resp


@pytest.mark.asyncio
async def test_skip_when_no_installation():
    with (
        patch("app.activities.run_publish.get_db_pool", return_value=_mock_pool(_row())),
        patch("app.activities.run_publish.httpx.AsyncClient") as client_cls,
    ):
        inst = client_cls.return_value
        # async context manager
        client_cls.return_value.__aenter__ = AsyncMock(return_value=inst)
        client_cls.return_value.__aexit__ = AsyncMock(return_value=False)
        inst.post = AsyncMock(
            return_value=_http_response({"skipped": True, "reason": "no GitHub App installation"})
        )
        out = await create_pr_activity(RUN_ID, REPO_ID)
    assert out.get("skipped") is True


@pytest.mark.asyncio
async def test_success_persists_pr_fields():
    row = _row(
        sandbox_id=None,
        branch_name="pr/1",
        github_repo_id=123456,
        github_installation_id="77",
    )
    with (
        patch("app.activities.run_publish.get_db_pool", return_value=_mock_pool(row)),
        patch("app.activities.run_publish.httpx.AsyncClient") as client_cls,
    ):
        inst = client_cls.return_value
        client_cls.return_value.__aenter__ = AsyncMock(return_value=inst)
        client_cls.return_value.__aexit__ = AsyncMock(return_value=False)
        inst.post = AsyncMock(
            return_value=_http_response({"prUrl": "https://github.com/x/y/pull/7", "prNumber": 7})
        )
        out = await create_pr_activity(RUN_ID, REPO_ID)
    assert out.get("pr_number") == 7


@pytest.mark.asyncio
async def test_route_failure_is_non_fatal():
    with (
        patch("app.activities.run_publish.get_db_pool", return_value=_mock_pool(_row())),
        patch("app.activities.run_publish.httpx.AsyncClient") as client_cls,
    ):
        inst = client_cls.return_value
        client_cls.return_value.__aenter__ = AsyncMock(return_value=inst)
        client_cls.return_value.__aexit__ = AsyncMock(return_value=False)
        inst.post = AsyncMock(side_effect=RuntimeError("connection refused"))
        out = await create_pr_activity(RUN_ID, REPO_ID)  # must not raise
    assert isinstance(out, dict)


# keep import used (ApplicationError referenced by contract docs above)
_ = ApplicationError
_ = ExecResult


@pytest.mark.asyncio
async def test_json_string_stored_findings_parsed_into_body():
    import json as _json

    stored = _json.dumps(
        [{"category": "style", "message": "Use logger", "file_path": "a.ts", "line_number": 3}]
    )
    row = _row(
        sandbox_id=None,
        branch_name="pr/1",
        github_repo_id=123456,
        github_installation_id="77",
        preflight_review=stored,
    )
    with (
        patch("app.activities.run_publish.get_db_pool", return_value=_mock_pool(row)),
        patch("app.activities.run_publish.httpx.AsyncClient") as client_cls,
    ):
        inst = client_cls.return_value
        client_cls.return_value.__aenter__ = AsyncMock(return_value=inst)
        client_cls.return_value.__aexit__ = AsyncMock(return_value=False)
        inst.post = AsyncMock(
            return_value=_http_response({"prUrl": "https://github.com/x/y/pull/7", "prNumber": 7})
        )
        await create_pr_activity(RUN_ID, REPO_ID)
    body = inst.post.call_args.kwargs["json"]["body"]
    assert "## AI Review" in body
    assert "Use logger" in body
