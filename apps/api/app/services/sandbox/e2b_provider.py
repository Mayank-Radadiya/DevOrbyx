"""Remote E2B sandboxes. Repository data is uploaded with egress disabled."""

import asyncio
import tarfile
import tempfile
from pathlib import Path

from app.services.sandbox.base import (
    ExecResult,
    SandboxError,
    SandboxHandle,
    SandboxProvider,
    SandboxRefusal,
    SandboxSpec,
)


class E2BSandboxProvider(SandboxProvider):
    """Execute commands through the optional async E2B SDK."""

    name = "e2b"

    def __init__(self, api_key: str) -> None:
        try:
            from e2b import AsyncSandbox, CommandExitException
        except ImportError:
            raise SandboxRefusal("sdk_unavailable") from None
        self._sdk = AsyncSandbox
        self._command_exit = CommandExitException
        self._api_key = api_key

    async def provision(self, spec: SandboxSpec) -> SandboxHandle:
        """Create isolated remote compute with a fixed lifetime and egress disabled."""
        from app.core.config import settings

        if not spec.user_id:
            raise SandboxError("Sandbox provisioning requires an authenticated user identity")
        sandbox = await self._sdk.create(
            template=spec.image,
            api_key=self._api_key,
            timeout=settings.SANDBOX_TIMEOUT_SECONDS,
            allow_internet_access=False,
            debug=False,
        )
        return SandboxHandle(self.name, sandbox.sandbox_id, spec.run_id, spec.user_id)

    async def prepare_workspace(self, handle: SandboxHandle, workspace: str) -> None:
        """Transfer a staged git checkout to the remote workspace without a GitHub token."""

        def archive_workspace(archive: Path) -> None:
            with tarfile.open(archive, "w:gz") as tar:
                tar.add(workspace, arcname=".")

        try:
            sandbox = await self._sdk.connect(handle.name, api_key=self._api_key, debug=False)
            with tempfile.TemporaryDirectory() as temp:
                archive = Path(temp) / "workspace.tar.gz"
                await asyncio.to_thread(archive_workspace, archive)
                await sandbox.commands.run("install -d -m 0777 /workspace", user="root")
                with archive.open("rb") as source:
                    await sandbox.files.write("/tmp/devorbyx-workspace.tar.gz", source)
                await sandbox.commands.run(
                    "tar --no-overwrite-dir -xzf /tmp/devorbyx-workspace.tar.gz -C /workspace "
                    "&& rm /tmp/devorbyx-workspace.tar.gz "
                    "&& git -C /workspace config user.email agent@devorbyx.dev "
                    "&& git -C /workspace config user.name devorbyx-agent"
                )
        except Exception:
            raise SandboxRefusal("workspace_setup_failed") from None

    async def exec(self, handle: SandboxHandle, command: str, timeout_s: int = 120) -> ExecResult:
        """Run a command in the remote checkout."""
        try:
            sandbox = await self._sdk.connect(handle.name, api_key=self._api_key, debug=False)
            result = await sandbox.commands.run(command, cwd="/workspace", timeout=timeout_s)
        except self._command_exit as exc:
            return ExecResult(exc.exit_code, exc.stdout or "", exc.stderr or "")
        except Exception:
            raise SandboxRefusal("execution_unavailable") from None
        return ExecResult(result.exit_code, result.stdout or "", result.stderr or "")

    async def teardown(self, handle: SandboxHandle) -> None:
        """Remove the remote sandbox directly by its recorded ID."""
        try:
            await self._sdk.kill(handle.name, api_key=self._api_key, debug=False)
        except Exception:
            raise SandboxError("Sandbox teardown failed") from None
