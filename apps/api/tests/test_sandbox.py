"""Unit tests for sandbox providers (Tasks 82-83)."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.core.config import settings
from app.services.sandbox.base import (
    SandboxError,
    SandboxSpec,
    get_sandbox_provider,
)
from app.services.sandbox.docker_provider import DockerSandboxProvider


def test_factory_defaults_to_docker():
    assert settings.SANDBOX_PROVIDER == "docker"
    provider = get_sandbox_provider()
    assert isinstance(provider, DockerSandboxProvider)
    assert provider.name == "docker"


def test_e2b_selection_fails_cleanly_without_package(monkeypatch):
    monkeypatch.setattr(settings, "SANDBOX_PROVIDER", "e2b")
    with patch.dict("sys.modules", {"e2b": None}):
        with pytest.raises(SandboxError, match="e2b"):
            get_sandbox_provider()


@pytest.mark.asyncio
async def test_provision_requires_user_identity():
    provider = DockerSandboxProvider()
    with pytest.raises(SandboxError, match="authenticated user identity"):
        await provider.provision(SandboxSpec(run_id="r1", user_id=""))


def _mock_docker_provider():
    """DockerSandboxProvider with a fully mocked docker client."""
    provider = DockerSandboxProvider()

    container = MagicMock()
    container.name = "devorbyx-run-test-run"
    container.labels = {
        "devorbyx.run_id": "test-run",
        "devorbyx.user_id": "u1",
    }

    exec_result = MagicMock()
    exec_result.exit_code = 0
    exec_result.output = (b"hello\n", b"")

    container.exec_run = MagicMock(return_value=exec_result)

    containers = MagicMock()
    containers.get = MagicMock(return_value=container)
    containers.run = MagicMock(return_value=container)

    client = MagicMock()
    client.containers = containers

    provider._client = client
    return provider, container


@pytest.mark.asyncio
async def test_provision_exec_teardown_happy_path():
    provider, container = _mock_docker_provider()

    handle = await provider.provision(SandboxSpec(run_id="test-run", user_id="u1"))
    assert handle.name == "devorbyx-run-test-run"
    assert handle.provider == "docker"
    kwargs = provider._client.containers.run.call_args.kwargs
    assert kwargs["network_mode"] == "none"
    assert kwargs["pids_limit"] == 128
    assert kwargs["labels"]["devorbyx.user_id"] == "u1"

    result = await provider.exec(handle, "echo hello")
    assert result.exit_code == 0
    assert result.stdout == "hello\n"
    assert not result.timed_out

    await provider.teardown(handle)
    container.remove.assert_called_with(force=True)


@pytest.mark.asyncio
async def test_exec_timeout_reports_timed_out():
    from types import SimpleNamespace

    provider, container = _mock_docker_provider()

    def hanging_exec(*args, **kwargs):
        return SimpleNamespace(exit_code=None, output=(None, None))

    container.exec_run = MagicMock(side_effect=hanging_exec)

    async def never_finishes(coro, **kwargs):
        coro.close()
        raise TimeoutError()

    with (
        patch(
            "app.services.sandbox.docker_provider.asyncio.wait_for",
            side_effect=never_finishes,
        ),
    ):
        handle = SimpleNamespace(name="devorbyx-run-test-run")
        result = await provider.exec(handle, "sleep 100", timeout_s=2)  # type: ignore[arg-type]

    assert result.timed_out
    assert result.exit_code == -1


@pytest.mark.asyncio
async def test_teardown_is_idempotent():
    provider = DockerSandboxProvider()
    containers = MagicMock()
    containers.get.side_effect = Exception("gone")
    provider._client = MagicMock(containers=containers)

    from app.services.sandbox.base import SandboxHandle

    await provider.teardown(
        SandboxHandle(provider="docker", name="x", run_id="r", user_id="u", labels={})
    )
    containers.get.assert_called_once()


# Keep AsyncMock imported for parity with other test modules' lint expectations.
_ = AsyncMock
