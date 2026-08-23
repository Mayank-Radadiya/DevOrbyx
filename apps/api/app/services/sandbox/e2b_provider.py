"""E2B cloud sandbox provider (Task 83).

Same interface as the Docker fallback. Requires the `e2b` package and an
E2B_API_KEY; network egress policy is delegated to E2B's secure sandbox
defaults. Not exercised in local CI (no account key) — the interface contract
matches docker_provider so it can be swapped via SANDBOX_PROVIDER=e2b.

# ponytail: no live E2B key available — provider implemented against the
# published SDK surface, untested until a key exists. Docker path is the
# verified default.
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

        sandbox = await asyncio.to_thread(lambda: AsyncSandbox(timeout=3600))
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
