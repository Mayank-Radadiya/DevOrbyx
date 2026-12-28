"""Shared sandbox execution and lifecycle interfaces."""

import logging
import shlex
from dataclasses import dataclass, field

from temporalio.exceptions import ApplicationError

logger = logging.getLogger(__name__)

SANDBOX_REFUSAL = "SandboxExecutionRefused"


class SandboxRefusal(ApplicationError):
    """An audited execution refusal that Temporal must never retry."""

    def __init__(self, reason: str) -> None:
        # Only fixed reason codes belong here. Provider responses can contain credentials.
        logger.warning(
            "sandbox_execution_refused: %s",
            reason,
            extra={"event": "sandbox_execution_refused", "sandbox_reason": reason},
        )
        super().__init__(
            "Sandbox execution refused. Check the worker sandbox configuration and availability.",
            type=SANDBOX_REFUSAL,
            non_retryable=True,
        )


def sandbox_refusal_cause(error: BaseException | None) -> ApplicationError | None:
    """Find a refusal after Temporal wraps an activity failure."""
    while error is not None:
        if isinstance(error, ApplicationError) and error.type == SANDBOX_REFUSAL:
            return error
        error = error.__cause__
    return None


class SandboxError(RuntimeError):
    pass


@dataclass
class ExecResult:
    exit_code: int
    stdout: str = ""
    stderr: str = ""
    timed_out: bool = False


@dataclass
class SandboxSpec:
    """Everything needed to provision a sandbox for one run."""

    run_id: str
    user_id: str
    image: str = "python:3.12-slim"
    cpus: float = 1.0
    memory_mb: int = 512
    pids_limit: int = 128
    # Legacy Docker fixture mount. Remote sandboxes receive a staged upload instead.
    workspace_dir: str | None = None


@dataclass
class SandboxHandle:
    provider: str
    name: str
    run_id: str
    user_id: str
    labels: dict = field(default_factory=dict)


class SandboxProvider:
    """Minimal interface every sandbox backend implements."""

    name = "base"

    async def provision(self, spec: SandboxSpec) -> SandboxHandle:
        raise NotImplementedError

    async def prepare_workspace(self, handle: SandboxHandle, workspace: str) -> None:
        """Load the staged checkout into the sandbox."""
        raise NotImplementedError

    async def exec(self, handle: SandboxHandle, command: str, timeout_s: int = 120) -> ExecResult:
        raise NotImplementedError

    async def write_file(self, handle: SandboxHandle, path: str, content: str) -> None:
        quoted_path = shlex.quote(path)
        await self.exec(handle, f'mkdir -p -- "$(dirname -- {quoted_path})"', timeout_s=30)
        await self.exec(handle, f"printf '%s' {shlex.quote(content)} > {quoted_path}", timeout_s=60)

    async def read_file(self, handle: SandboxHandle, path: str) -> str:
        result = await self.exec(handle, f"cat -- {shlex.quote(path)}", timeout_s=30)
        if result.exit_code != 0:
            raise SandboxError(f"read_file failed for {path}: {result.stderr[:200]}")
        return result.stdout

    async def teardown(self, handle: SandboxHandle) -> None:
        raise NotImplementedError


def get_sandbox_provider() -> SandboxProvider:
    """Select the explicitly configured execution provider."""
    from app.core.config import settings

    name = (settings.SANDBOX_PROVIDER or "").strip()
    if name in ("", "off", "disabled"):
        raise SandboxRefusal("provider_disabled")
    if name != "e2b":
        raise SandboxRefusal("unsupported_provider")
    return _e2b_provider()


def _e2b_provider() -> SandboxProvider:
    from app.core.config import settings
    from app.services.sandbox.e2b_provider import E2BSandboxProvider

    key = (settings.E2B_API_KEY or "").strip()
    if not key:
        raise SandboxRefusal("credentials_missing")
    return E2BSandboxProvider(key)


async def provision_sandbox(provider: SandboxProvider, spec: SandboxSpec) -> SandboxHandle:
    """Provision before touching repository data and redact any provider failure."""
    try:
        return await provider.provision(spec)
    except SandboxRefusal:
        raise
    except Exception:
        raise SandboxRefusal("provision_failed") from None


def get_sandbox_execution(
    sandbox_id: str | None, run_id: str = "", user_id: str = ""
) -> tuple[SandboxProvider, SandboxHandle]:
    """Resolve a registered run sandbox for execution under the current policy."""
    provider = get_sandbox_provider()
    if not sandbox_id:
        raise SandboxRefusal("sandbox_missing")
    if _is_legacy_docker(sandbox_id):
        raise SandboxRefusal("provider_mismatch")
    return provider, SandboxHandle(provider.name, sandbox_id, run_id, user_id)


def _is_legacy_docker(sandbox_id: str) -> bool:
    return sandbox_id.startswith("devorbyx-run-")


async def teardown_sandbox(sandbox_id: str, run_id: str, provider_name: str | None = None) -> None:
    """Remove existing compute even when new executions are disabled."""
    if provider_name is None:
        provider_name = "docker" if _is_legacy_docker(sandbox_id) else "e2b"
    if provider_name == "docker" and _is_legacy_docker(sandbox_id):
        from app.services.sandbox.docker_provider import DockerSandboxProvider

        provider = DockerSandboxProvider()
    elif provider_name == "e2b":
        provider = _e2b_provider()
    else:
        raise SandboxError("Unknown sandbox provider for teardown")
    await provider.teardown(SandboxHandle(provider.name, sandbox_id, run_id, ""))
