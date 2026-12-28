"""Unit tests for run_tests_activity: skip, fail, and pass paths."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.services.sandbox.base import SandboxHandle

HANDLE = SandboxHandle("e2b", "sb-123", "", "")

RUN_ID = "11111111-1111-1111-1111-111111111111"


def _mock_pool(row):
    conn = AsyncMock()
    conn.fetchrow.return_value = row
    ctx = MagicMock()
    ctx.__aenter__ = AsyncMock(return_value=conn)
    ctx.__aexit__ = AsyncMock(return_value=False)
    pool = MagicMock()
    pool.acquire.return_value = ctx
    return pool


@pytest.mark.asyncio
async def test_skips_when_no_commands_configured():
    from app.activities.run_testing import run_tests_activity

    # PRD Section 4 bullet 8: the testing guardrail is mandatory — an
    # unconfigured repo must FAIL LOUD (test_failed), never silently skip to a PR.
    row = {"sandbox_id": "sb-123", "test_command": None, "lint_command": None}
    with (
        patch("app.activities.run_testing.get_db_pool") as gp,
        patch("app.activities.run_testing.emit_event", new=AsyncMock(return_value={})),
        patch(
            "app.activities.run_testing.get_sandbox_execution", return_value=(MagicMock(), HANDLE)
        ),
    ):
        gp.return_value = _mock_pool(row)
        with pytest.raises(ApplicationError) as exc_info:
            await run_tests_activity(RUN_ID)
    assert exc_info.value.type == "TestsFailed"
    assert "guardrail" in str(exc_info.value.message).lower()


@pytest.mark.asyncio
async def test_failing_command_raises_tests_failed():
    from app.activities.run_testing import run_tests_activity
    from app.services.sandbox.base import ExecResult

    row = {
        "sandbox_id": "sb-123",
        "test_command": "exit 1",
        "lint_command": None,
    }
    provider = MagicMock()
    provider.exec = AsyncMock(return_value=ExecResult(exit_code=1, stdout="", stderr="boom"))
    with (
        patch("app.activities.run_testing.get_db_pool") as gp,
        patch("app.activities.run_testing.get_sandbox_execution", return_value=(provider, HANDLE)),
    ):
        gp.return_value = _mock_pool(row)
        with pytest.raises(ApplicationError) as exc_info:
            await run_tests_activity(RUN_ID)
    assert exc_info.value.type == "TestsFailed"


@pytest.mark.asyncio
async def test_passing_commands_succeed():
    from app.activities.run_testing import run_tests_activity
    from app.services.sandbox.base import ExecResult

    row = {
        "sandbox_id": "sb-123",
        "test_command": "true",
        "lint_command": "true",
    }
    provider = MagicMock()
    provider.exec = AsyncMock(return_value=ExecResult(exit_code=0, stdout="ok", stderr=""))
    with (
        patch("app.activities.run_testing.get_db_pool") as gp,
        patch("app.activities.run_testing.get_sandbox_execution", return_value=(provider, HANDLE)),
    ):
        gp.return_value = _mock_pool(row)
        out = await run_tests_activity(RUN_ID)
    assert out["passed"] is True


@pytest.mark.asyncio
async def test_disabled_sandbox_refuses_before_resolving_test_commands(monkeypatch):
    from app.activities.run_testing import run_tests_activity

    monkeypatch.setattr(settings, "SANDBOX_PROVIDER", "")
    row = {"sandbox_id": "sb-123", "test_command": "pytest", "lint_command": None}
    with (
        patch("app.activities.run_testing.get_db_pool", return_value=_mock_pool(row)),
        patch("app.services.config_sync.resolve_effective_config") as config,
    ):
        with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
            await run_tests_activity(RUN_ID)
    assert exc.value.non_retryable
    config.assert_not_called()
