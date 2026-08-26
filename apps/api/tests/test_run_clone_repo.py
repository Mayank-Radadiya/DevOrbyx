"""Regression: _clone_repo must run `git clone` with cwd=workspace.

Bug (found in verification): the clone subprocess inherited the worker's CWD,
so cloning into '.' failed with "destination path '.' already exists and is
not an empty directory" on every run.
"""

import asyncio
from unittest.mock import AsyncMock, patch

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
