"""Regression: _clone_repo must run `git clone` with cwd=workspace.

Bug (found in verification): the clone subprocess inherited the worker's CWD,
so cloning into '.' failed with "destination path '.' already exists and is
not an empty directory" on every run.
"""

import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from temporalio.exceptions import ApplicationError

import app.activities.run_execution as rexec


class _FakeConn:
    async def fetchrow(self, *args, **kwargs):
        return {
            "full_name": "owner/repo",
            "default_branch": "main",
            "github_installation_id": 12345,
        }


class _FakePool:
    def acquire(self):
        return self

    async def __aenter__(self):
        return _FakeConn()

    async def __aexit__(self, *exc):
        return False


class _FakeProc:
    returncode = 0

    async def communicate(self):
        return (b"", b"")


def test_clone_runs_inside_workspace(tmp_path):
    calls = []

    async def fake_exec(*args, cwd=None, **kwargs):
        calls.append((args, cwd))
        return _FakeProc()

    with patch.object(rexec, "get_db_pool", AsyncMock(return_value=_FakePool())):
        with patch(
            "app.services.github_auth.get_installation_access_token",
            AsyncMock(return_value="tok"),
        ):
            with patch.object(asyncio, "create_subprocess_exec", side_effect=fake_exec):
                branch = asyncio.run(
                    rexec._clone_repo(
                        "11111111-1111-4111-8111-111111111111",
                        "22222222-2222-4222-8222-222222222222",
                        str(tmp_path),
                    )
                )

    assert branch == "devorbit/run-22222222"
    clone_call = next(c for c in calls if c[0][1] == "clone")
    assert clone_call[1] == str(tmp_path), "clone must execute inside the workspace dir"
    checkout = next(c for c in calls if c[0][1] == "checkout")
    assert checkout[1] == str(tmp_path)


@pytest.mark.asyncio
async def test_refused_provision_does_not_clone(monkeypatch):
    monkeypatch.setattr(rexec.settings, "SANDBOX_PROVIDER", "")
    with patch.object(rexec, "_clone_repo", new_callable=AsyncMock) as clone:
        with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
            await rexec.provision_sandbox_activity(
                "22222222-2222-4222-8222-222222222222", "repo", "user"
            )
    assert exc.value.non_retryable
    clone.assert_not_awaited()


@pytest.mark.asyncio
async def test_workspace_setup_failure_destroys_provisioned_sandbox(tmp_path):
    provider = AsyncMock()
    provider.prepare_workspace.side_effect = rexec.SandboxRefusal("workspace_setup_failed")
    with (
        patch.object(rexec, "get_sandbox_provider", return_value=provider),
        patch.object(rexec, "_clone_repo", return_value="run-branch") as clone,
        patch.object(rexec, "workspace_dir_for", return_value=str(tmp_path / "workspace")),
    ):
        with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
            await rexec.provision_sandbox_activity("run", "repo", "user")
    assert exc.value.non_retryable
    clone.assert_awaited_once()
    provider.teardown.assert_awaited_once_with(provider.provision.return_value)


@pytest.mark.asyncio
@pytest.mark.parametrize("fail", [True, False])
async def test_cancel_teardown_retains_handle_on_failure(fail):
    from app.routers import runs_internal

    conn = AsyncMock()
    conn.fetchval.return_value = "remote-sandbox"
    conn.execute.return_value = "UPDATE 1"
    pool = AsyncMock()
    pool.acquire = lambda: pool
    pool.__aenter__.return_value = conn
    run_id = "22222222-2222-4222-8222-222222222222"

    with (
        patch.object(runs_internal, "get_db_pool", return_value=pool),
        patch.object(runs_internal, "teardown_sandbox", new_callable=AsyncMock) as teardown,
        patch.object(runs_internal, "emit_event") as audit,
    ):
        if fail:
            teardown.side_effect = RuntimeError("API unavailable")
        result = await runs_internal.teardown_run_sandbox(run_id)

    assert result == {"torn_down": not fail, "sandbox_id": "remote-sandbox"}
    teardown.assert_awaited_once_with("remote-sandbox", run_id)
    if fail:
        conn.execute.assert_not_awaited()
        audit.assert_not_awaited()
    else:
        conn.execute.assert_awaited_once()
        audit.assert_awaited_once()
