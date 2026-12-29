"""Task 182 — Categorization Render Test for AI Review markdown."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.activities.run_publish import create_pr_activity, format_ai_review_section
from app.services.sandbox.base import ExecResult, SandboxProvider

pytestmark = pytest.mark.usefixtures("internal_service_credential")

RUN_ID = "11111111-1111-1111-1111-111111111111"
REPO_ID = "22222222-2222-2222-2222-222222222222"


def _mock_pool(row):
    conn = AsyncMock()
    conn.fetchrow.return_value = row
    conn.fetch.return_value = []
    conn.execute = AsyncMock(return_value="UPDATE 1")
    ctx = MagicMock()
    ctx.__aenter__ = AsyncMock(return_value=conn)
    ctx.__aexit__ = AsyncMock(return_value=False)
    pool = MagicMock()
    pool.acquire.return_value = ctx
    return pool


def _row(**overrides):
    base = {
        "sandbox_id": "sb-123",
        "branch_name": "devorbit/run-x",
        "plan": {"summary": "s"},
        "preflight_review": None,
        "github_repo_id": None,
        "full_name": "org-a/repo-1",
        "default_branch": "main",
        "org_slug": "org-a",
        "repo_slug": "repo-1",
    }
    base.update(overrides)
    return base


def _http(payload: dict, status: int = 200):
    resp = MagicMock()
    resp.status_code = status
    resp.json.return_value = payload
    resp.text = str(payload)
    return resp


def _findings():
    return [
        {
            "category": "style",
            "message": "Use double quotes",
            "file_path": "a.py",
            "line_number": 1,
        },
        {"category": "convention", "message": "Missing docstring", "file_path": "b.py"},
        {"category": "potential_issue", "message": "Possible None deref"},
    ]


def test_categorization_render():
    md = format_ai_review_section(_findings())
    assert "## AI Review" in md
    assert "### Style" in md
    assert "### Convention" in md
    assert "### Potential Issue" in md
    assert "Use double quotes" in md
    assert "Missing docstring" in md
    assert "Possible None deref" in md


def test_empty_state():
    md = format_ai_review_section([])
    assert "## AI Review" in md
    assert "No style or convention deviations found" in md


def test_truncation_directs_to_dashboard():
    findings = [{"category": "style", "message": f"nitpick {i}"} for i in range(15)]
    md = format_ai_review_section(findings, run_url="https://app/runs/123", max_items=10)
    assert "nitpick 0" in md
    assert "dashboard" in md.lower()
    # top 10 shown, rest truncated
    assert "nitpick 14" not in md


def test_unknown_category_falls_back_to_potential_issue():
    md = format_ai_review_section([{"category": "weird", "message": "x"}])
    assert "### Potential Issue" in md
    assert "- x" in md


@pytest.fixture
def publish_sandbox(monkeypatch: pytest.MonkeyPatch) -> None:
    """Provide an empty sandbox diff for the PR body tests."""
    provider = MagicMock(spec=SandboxProvider)
    provider.name = "e2b"
    provider.exec.return_value = ExecResult(exit_code=0, stdout="---FILES---\n---STAT---\n")
    monkeypatch.setattr("app.services.sandbox.base.get_sandbox_provider", lambda: provider)


@pytest.mark.usefixtures("publish_sandbox")
@pytest.mark.asyncio
async def test_pr_body_includes_ai_review_section():
    findings = [
        {"category": "style", "message": "Use double quotes"},
        {"category": "convention", "message": "Missing docstring"},
        {"category": "potential_issue", "message": "Possible None deref"},
    ]
    with (
        patch("app.activities.run_publish.get_db_pool", return_value=_mock_pool(_row())),
        patch("app.activities.run_publish.httpx.AsyncClient") as client_cls,
    ):
        inst = client_cls.return_value
        client_cls.return_value.__aenter__ = AsyncMock(return_value=inst)
        client_cls.return_value.__aexit__ = AsyncMock(return_value=False)
        inst.post = AsyncMock(return_value=_http({"prUrl": "https://x/y/1", "prNumber": 1}))
        await create_pr_activity(RUN_ID, REPO_ID, findings)
        sent = inst.post.call_args.kwargs.get("json", {})
        body = sent.get("body", "")
    assert "## AI Review" in body
    assert "### Style" in body
    assert "### Convention" in body
    assert "### Potential Issue" in body


@pytest.mark.usefixtures("publish_sandbox")
@pytest.mark.asyncio
async def test_pr_body_empty_findings_graceful():
    with (
        patch("app.activities.run_publish.get_db_pool", return_value=_mock_pool(_row())),
        patch("app.activities.run_publish.httpx.AsyncClient") as client_cls,
    ):
        inst = client_cls.return_value
        client_cls.return_value.__aenter__ = AsyncMock(return_value=inst)
        client_cls.return_value.__aexit__ = AsyncMock(return_value=False)
        inst.post = AsyncMock(return_value=_http({"prUrl": "https://x/y/1", "prNumber": 1}))
        out = await create_pr_activity(RUN_ID, REPO_ID, [])
        sent = inst.post.call_args.kwargs.get("json", {})
    assert "No style or convention deviations found" in sent.get("body", "")
    assert out.get("pr_number") == 1
