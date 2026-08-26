"""E2B cloud sandbox provider (Task 83).

Same interface as the Docker fallback. Requires the `e2b` package and an
E2B_API_KEY. CPU/memory caps come from SandboxSpec; lifetime comes from
SANDBOX_TIMEOUT_SECONDS (default 30 min per PRD).

Egress ceiling (# ponytail): E2B's SDK exposes no per-domain allowlist, so
fine-grained egress policy cannot be enforced from our code. SANDBOX_PROVIDER
therefore defaults to docker (`network_mode='none'` — zero egress); choose
e2b only when platform-level network isolation is acceptable for the org.
Not exercised in local CI (no account key) — implemented against the published
SDK surface.
"""

import asyncio

from app.services.sandbox.base import (
    ExecResult,
    SandboxError,
    SandboxHandle,
    SandboxProvider,
    SandboxSpec,
)


class E2BSandboxProvider(SandboxProvider):
    name = "e2b"

    def __init__(self) -> None:
        try:
            from e2b import AsyncSandbox as _AsyncSandbox  # noqa: F401
        except ImportError as exc:
            raise SandboxError(
                "SANDBOX_PROVIDER=e2b but the 'e2b' package is not installed"
            ) from exc

    async def provision(self, spec: SandboxSpec) -> SandboxHandle:
        if not spec.user_id:
            raise SandboxError("Sandbox provisioning requires an authenticated user identity")
        from e2b import AsyncSandbox

        from app.core.config import settings

        sandbox = await asyncio.to_thread(
            lambda: AsyncSandbox(
                timeout=settings.SANDBOX_TIMEOUT_SECONDS,
                cpu_count=max(1, int(spec.cpus)),
                memory_mb=int(spec.memory_mb),
            )
        )
        return SandboxHandle(
            provider=self.name,
            name=sandbox.sandbox_id,
            run_id=spec.run_id,
            user_id=spec.user_id,
            labels={"e2b_sandbox_id": sandbox.sandbox_id},
        )

    async def exec(self, handle: SandboxHandle, command: str, timeout_s: int = 120) -> ExecResult:
        from e2b import AsyncSandbox

        from app.services.sandbox.base import ExecResult

        sandbox = AsyncSandbox.connect(handle.name)
        result = await asyncio.to_thread(lambda: sandbox.commands.run(command, timeout=timeout_s))
        return ExecResult(
            exit_code=result.exit_code or 0,
            stdout=result.stdout or "",
            stderr=result.stderr or "",
        )

    async def teardown(self, handle: SandboxHandle) -> None:
        from e2b import AsyncSandbox

        sandbox = AsyncSandbox.connect(handle.name)
        await asyncio.to_thread(sandbox.kill)
