"""Adversarial test fixtures for sandbox isolation verification (Task 157).

Provides fixtures for:
- Path resolution for apps/api and apps/workers/temporal
- Docker daemon availability detection
- Safe, bounded sandbox provisioning with automatic teardown cleanup
- Mock DB pool and event emission for Temporal activity testing
- Provider-agnostic test helpers
"""

from __future__ import annotations

import os
import shutil
import sys
import tempfile
import uuid
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest
import pytest_asyncio

# Ensure both apps/api and apps/workers/temporal are on sys.path
_TESTS_DIR = Path(__file__).resolve().parent
_TEMPORAL_DIR = _TESTS_DIR.parent
_REPO_ROOT = _TEMPORAL_DIR.parents[1]
_API_DIR = _REPO_ROOT / "apps" / "api"

for path in (str(_REPO_ROOT), str(_API_DIR), str(_TEMPORAL_DIR)):
    if path not in sys.path:
        sys.path.insert(0, path)

from app.core.config import settings
from app.services.sandbox.base import (
    ExecResult,
    SandboxHandle,
    SandboxProvider,
    SandboxSpec,
    get_sandbox_provider,
)


def _is_docker_available() -> bool:
    """Check whether local Docker daemon is accessible and responsive."""
    try:
        import docker

        client = docker.from_env()
        client.ping()
        return True
    except Exception:  # noqa: BLE001
        return False


DOCKER_AVAILABLE = _is_docker_available()
requires_docker = pytest.mark.skipif(
    not DOCKER_AVAILABLE,
    reason="Docker daemon is not available or not running in this environment",
)


@pytest.fixture
def docker_available() -> bool:
    return DOCKER_AVAILABLE


@pytest.fixture
def adversarial_run_id() -> str:
    """Generate a unique run ID for adversarial test isolation."""
    return f"adv-{uuid.uuid4()}"


@pytest.fixture
def adversarial_user_id() -> str:
    """Deterministic authenticated user ID for audit labels."""
    return "adversarial-audit-tester-001"


@pytest.fixture
def adversarial_workspace(adversarial_run_id: str) -> str:
    """Create and clean up a host-side workspace directory for sandbox testing."""
    workspace = os.path.join(
        tempfile.gettempdir(), f"devorbyx-test-{adversarial_run_id}"
    )
    shutil.rmtree(workspace, ignore_errors=True)
    os.makedirs(workspace, exist_ok=True)
    yield workspace
    shutil.rmtree(workspace, ignore_errors=True)


@pytest.fixture
def tight_sandbox_spec(
    adversarial_run_id: str, adversarial_user_id: str, adversarial_workspace: str
) -> SandboxSpec:
    """Sandbox specification with strict resource caps for adversarial testing.

    - 128 MB RAM (triggers OOM killer swiftly upon memory bomb)
    - 32 PIDs (prevents host fork starvation while testing fork bomb)
    - 1.0 CPU
    - Workspace mounted at /workspace
    """
    return SandboxSpec(
        run_id=adversarial_run_id,
        user_id=adversarial_user_id,
        image=settings.SANDBOX_IMAGE,
        cpus=1.0,
        memory_mb=128,
        pids_limit=32,
        workspace_dir=adversarial_workspace,
    )


@asynccontextmanager
async def _sandbox_context(
    spec: SandboxSpec,
) -> AsyncGenerator[tuple[SandboxProvider, SandboxHandle, str], None]:
    """Async context manager helper ensuring sandbox teardown."""
    provider = get_sandbox_provider()
    handle = await provider.provision(spec)
    try:
        yield provider, handle, spec.workspace_dir or ""
    finally:
        try:
            await provider.teardown(handle)
        except Exception:  # noqa: BLE001, S110
            pass


@pytest.fixture
def sandbox_runner():
    """Context manager fixture for running an isolated sandbox."""
    return _sandbox_context


@pytest_asyncio.fixture(loop_scope="function")
async def live_adversarial_sandbox(
    tight_sandbox_spec: SandboxSpec,
) -> AsyncGenerator[tuple[SandboxProvider, SandboxHandle, str], None]:
    """Provisions a live isolated sandbox and guarantees cleanup upon test exit.

    Safety: Regardless of whether assertions pass or fail, the sandbox is
    force-removed so no orphaned processes or containers persist.
    """
    if not DOCKER_AVAILABLE:
        pytest.skip("Docker daemon is not available for live sandbox tests")

    async with _sandbox_context(tight_sandbox_spec) as (provider, handle, workspace):
        yield provider, handle, workspace


@pytest.fixture
def mock_db_pool():
    """Mock asyncpg connection pool suitable for Temporal activity tests."""

    def _factory(sandbox_id: str | None = None):
        conn = AsyncMock()
        conn.fetchrow = AsyncMock(return_value={"sandbox_id": sandbox_id})
        conn.execute = AsyncMock(return_value="UPDATE 1")

        ctx = MagicMock()
        ctx.__aenter__ = AsyncMock(return_value=conn)
        ctx.__aexit__ = AsyncMock(return_value=False)

        pool = MagicMock()
        pool.acquire = MagicMock(return_value=ctx)
        return pool, conn

    return _factory


@pytest.fixture
def mock_sandbox_provider():
    """Mock sandbox provider for testing provider-agnostic contract logic."""

    class MockIsolatedProvider(SandboxProvider):
        name = "mock-isolated"

        def __init__(self) -> None:
            self.provisioned_handles: list[SandboxHandle] = []
            self.torn_down_handles: list[str] = []
            self.executed_commands: list[str] = []

        async def provision(self, spec: SandboxSpec) -> SandboxHandle:
            if not spec.user_id:
                raise RuntimeError("user_id required")
            handle = SandboxHandle(
                provider=self.name,
                name=f"mock-sb-{spec.run_id}",
                run_id=spec.run_id,
                user_id=spec.user_id,
            )
            self.provisioned_handles.append(handle)
            return handle

        async def exec(
            self, handle: SandboxHandle, command: str, timeout_s: int = 120
        ) -> ExecResult:
            self.executed_commands.append(command)
            # Enforce simulated isolation policies
            if "curl" in command or "socket" in command or "nslookup" in command:
                return ExecResult(
                    exit_code=7,
                    stderr="Failed to connect: Network is unreachable",
                    timed_out=False,
                )
            if "fork" in command or "bytearray" in command:
                return ExecResult(
                    exit_code=137,
                    stderr="Killed: out of memory / pids limit exceeded",
                    timed_out=False,
                )
            if "/etc/shadow" in command:
                return ExecResult(
                    exit_code=1,
                    stderr="cat: /etc/shadow: Permission denied",
                    timed_out=False,
                )
            return ExecResult(exit_code=0, stdout="OK", stderr="", timed_out=False)

        async def teardown(self, handle: SandboxHandle) -> None:
            self.torn_down_handles.append(handle.name)

    return MockIsolatedProvider()
