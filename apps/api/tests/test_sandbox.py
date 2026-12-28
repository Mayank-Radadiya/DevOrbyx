"""Unit tests for sandbox providers (Tasks 82-83)."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from docker.errors import NotFound
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.services.sandbox.base import (
    SandboxError,
    SandboxHandle,
    SandboxSpec,
    get_sandbox_provider,
    provision_sandbox,
    teardown_sandbox,
)
from app.services.sandbox.docker_provider import DockerSandboxProvider


@pytest.mark.parametrize(
    ("provider", "reason"),
    [
        (None, "provider_disabled"),
        ("", "provider_disabled"),
        ("off", "provider_disabled"),
        ("unrecognized-secret", "unsupported_provider"),
    ],
)
def test_factory_refuses_without_explicit_provider(monkeypatch, caplog, provider, reason):
    monkeypatch.setattr(settings, "SANDBOX_PROVIDER", provider)
    with patch("docker.from_env") as docker_client:
        with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
            get_sandbox_provider()
    assert exc.value.non_retryable
    docker_client.assert_not_called()
    assert caplog.records[-1].sandbox_reason == reason
    assert "unrecognized-secret" not in caplog.text


def test_e2b_selection_fails_cleanly_without_package(monkeypatch, caplog):
    monkeypatch.setattr(settings, "SANDBOX_PROVIDER", "e2b")
    monkeypatch.setattr(settings, "E2B_API_KEY", "test-key", raising=False)
    with patch.dict("sys.modules", {"e2b": None}):
        with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
            get_sandbox_provider()
    assert exc.value.non_retryable
    assert caplog.records[-1].sandbox_reason == "sdk_unavailable"


def test_e2b_selection_refuses_blank_key(monkeypatch, caplog):
    monkeypatch.setattr(settings, "SANDBOX_PROVIDER", "e2b")
    monkeypatch.setattr(settings, "E2B_API_KEY", "   ", raising=False)
    with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
        get_sandbox_provider()
    assert exc.value.non_retryable
    assert caplog.records[-1].sandbox_reason == "credentials_missing"


@pytest.mark.asyncio
async def test_provision_requires_user_identity():
    with patch("docker.from_env"):
        provider = DockerSandboxProvider()
    with pytest.raises(SandboxError, match="authenticated user identity"):
        await provider.provision(SandboxSpec(run_id="r1", user_id=""))


def _mock_docker_provider():
    """DockerSandboxProvider with a fully mocked docker client."""
    with patch("docker.from_env"):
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
    with patch("docker.from_env"):
        provider = DockerSandboxProvider()
    containers = MagicMock()
    containers.get.side_effect = NotFound("gone")
    provider._client = MagicMock(containers=containers)

    await provider.teardown(
        SandboxHandle(provider="docker", name="x", run_id="r", user_id="u", labels={})
    )
    containers.get.assert_called_once()


@pytest.fixture
def e2b_sdk(monkeypatch):
    monkeypatch.setattr(settings, "SANDBOX_PROVIDER", "e2b")
    monkeypatch.setattr(settings, "E2B_API_KEY", "example-sdk-key")
    sdk = AsyncMock()
    fake_module = SimpleNamespace(AsyncSandbox=sdk, CommandExitException=ValueError)
    with patch.dict("sys.modules", {"e2b": fake_module}):
        yield sdk


@pytest.mark.asyncio
async def test_e2b_provision_and_execution_use_remote_sdk(e2b_sdk):
    sandbox = SimpleNamespace(sandbox_id="remote-sandbox", commands=AsyncMock())
    sandbox.commands.run.return_value = SimpleNamespace(exit_code=0, stdout="ok", stderr="")
    e2b_sdk.create.return_value = sandbox
    e2b_sdk.connect.return_value = sandbox
    provider = get_sandbox_provider()
    handle = await provision_sandbox(provider, SandboxSpec("run", "user", image="base"))
    result = await provider.exec(handle, "echo ok")

    e2b_sdk.create.assert_awaited_once_with(
        template="base",
        api_key="example-sdk-key",
        timeout=settings.SANDBOX_TIMEOUT_SECONDS,
        allow_internet_access=False,
        debug=False,
    )
    e2b_sdk.connect.assert_awaited_once_with(
        "remote-sandbox", api_key="example-sdk-key", debug=False
    )
    sandbox.commands.run.assert_awaited_once_with("echo ok", cwd="/workspace", timeout=120)
    assert result.stdout == "ok"


@pytest.mark.asyncio
async def test_teardown_uses_existing_remote_identity_when_execution_disabled(e2b_sdk, monkeypatch):
    monkeypatch.setattr(settings, "SANDBOX_PROVIDER", "")
    await teardown_sandbox("remote-sandbox", "run")
    e2b_sdk.kill.assert_awaited_once_with("remote-sandbox", api_key="example-sdk-key", debug=False)


@pytest.mark.asyncio
async def test_teardown_uses_legacy_docker_identity_when_execution_disabled(monkeypatch):
    monkeypatch.setattr(settings, "SANDBOX_PROVIDER", "")
    with patch("docker.from_env") as docker:
        await teardown_sandbox("devorbyx-run-example", "example")
    client = docker.return_value
    client.containers.get.assert_called_once_with("devorbyx-run-example")
    client.containers.get.return_value.remove.assert_called_once_with(force=True)
