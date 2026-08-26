"""Shared sandbox interface for Epic 7 execution (Tasks 82/83).

A sandbox is an isolated execution environment where the agent edits code and
runs commands. GitHub operations NEVER happen inside the sandbox (they are
done host-side via Octokit), so the local Docker provider disables networking
entirely — the strongest possible egress story.
"""

from dataclasses import dataclass, field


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
    # Host path bind-mounted at /workspace by the docker provider. The repo is
    # cloned host-side (the container has no network); e2b ignores this and
    # starts empty — ponytail: e2b file upload when a cloud provider is needed.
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

    async def exec(self, handle: SandboxHandle, command: str, timeout_s: int = 120) -> ExecResult:
        raise NotImplementedError

    async def write_file(self, handle: SandboxHandle, path: str, content: str) -> None:
        await self.exec(handle, f"mkdir -p $(dirname {path})", timeout_s=30)
        escaped = content.replace("'", "'\\''")
        await self.exec(handle, f"printf '%s' '{escaped}' > {path}", timeout_s=60)

    async def read_file(self, handle: SandboxHandle, path: str) -> str:
        result = await self.exec(handle, f"cat {path}", timeout_s=30)
        if result.exit_code != 0:
            raise SandboxError(f"read_file failed for {path}: {result.stderr[:200]}")
        return result.stdout

    async def teardown(self, handle: SandboxHandle) -> None:
        raise NotImplementedError


def get_sandbox_provider() -> SandboxProvider:
    from app.core.config import settings

    if settings.SANDBOX_PROVIDER == "e2b":
        from app.services.sandbox.e2b_provider import E2BSandboxProvider

        return E2BSandboxProvider()
    # 'docker' and its spec-literal alias 'local' (Task 82) both mean the
    # local Docker fallback.
    from app.services.sandbox.docker_provider import DockerSandboxProvider

    return DockerSandboxProvider()
