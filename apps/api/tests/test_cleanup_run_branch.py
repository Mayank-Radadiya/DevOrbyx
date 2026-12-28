"""T130: cleanup_run_branch_activity — the rollback branch-deletion path.

The Gate B workflow test mocks this activity away; these unit tests cover the
real one: DB lookup of branch/pr, the internal web API call that deletes the
remote ref via Octokit, and best-effort failure semantics.
"""

from __future__ import annotations

import httpx
import pytest

from app.activities import run_execution

pytestmark = pytest.mark.usefixtures("internal_service_credential")


class _FakeResponse:
    def raise_for_status(self) -> None:
        return None


class _FakeClient:
    calls: list[dict] = []
    fail: bool = False

    def __init__(self, **kwargs) -> None:
        pass

    async def __aenter__(self) -> _FakeClient:
        return self

    async def __aexit__(self, *exc_info) -> bool:
        return False

    async def post(self, url: str, headers=None, json=None) -> _FakeResponse:
        type(self).calls.append({"url": url, "headers": headers, "json": json})
        if type(self).fail:
            raise RuntimeError("github unreachable")
        return _FakeResponse()


def _install(monkeypatch: pytest.MonkeyPatch, row: dict | None) -> None:
    class _Conn:
        async def fetchrow(self, *_a, **_k):
            return row

    class _Acquire:
        async def __aenter__(self):
            return _Conn()

        async def __aexit__(self, *exc_info) -> bool:
            return False

    class _Pool:
        def acquire(self):
            return _Acquire()

    async def fake_pool():
        return _Pool()

    monkeypatch.setattr(run_execution, "get_db_pool", fake_pool)
    _FakeClient.calls = []
    _FakeClient.fail = False
    monkeypatch.setattr(httpx, "AsyncClient", _FakeClient)


@pytest.mark.asyncio
async def test_cleanup_deletes_branch_and_closes_pr(monkeypatch: pytest.MonkeyPatch):
    """Happy path: posts branchName + prNumber to the internal cleanup endpoint."""
    _install(
        monkeypatch,
        {"branch_name": "devorbit/run-abc12345", "pr_number": 42, "repo_id": "repo-uuid"},
    )

    result = await run_execution.cleanup_run_branch_activity("00000000-0000-0000-0000-000000000001")

    assert result == {"cleaned": True, "branch": "devorbit/run-abc12345"}
    assert len(_FakeClient.calls) == 1
    call = _FakeClient.calls[0]
    assert call["url"].endswith("/api/internal/repos/repo-uuid/cleanup-run")
    assert call["json"] == {"branchName": "devorbit/run-abc12345", "prNumber": 42}
    assert call["headers"]["X-Internal-Secret"]  # secret header present


@pytest.mark.asyncio
async def test_cleanup_noop_without_branch(monkeypatch: pytest.MonkeyPatch):
    """No branch_name on the run → no GitHub call at all."""
    _install(monkeypatch, None)

    result = await run_execution.cleanup_run_branch_activity("00000000-0000-0000-0000-000000000002")

    assert result == {"cleaned": False, "reason": "no branch_name on run"}
    assert _FakeClient.calls == []


@pytest.mark.asyncio
async def test_cleanup_is_best_effort_on_failure(monkeypatch: pytest.MonkeyPatch):
    """GitHub outage must not raise — rollback stays best-effort."""
    _install(
        monkeypatch,
        {"branch_name": "devorbit/run-fail", "pr_number": None, "repo_id": "repo-uuid"},
    )
    _FakeClient.fail = True

    result = await run_execution.cleanup_run_branch_activity("00000000-0000-0000-0000-000000000003")

    assert result["cleaned"] is False
    assert "github unreachable" in result["reason"]
