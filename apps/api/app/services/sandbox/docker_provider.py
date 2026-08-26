"""Local Docker sandbox provider (Task 82 fallback).

Security posture:
- network_mode='none' — the container has NO egress at all. The agent loop
  runs host-side; only tool commands execute inside. GitHub + LLM traffic
  never originates from the sandbox.
- CPU / memory / PID caps enforced by the Docker engine.
- Every provision call requires an authenticated user_id, recorded in
  container labels for audit.
"""

import asyncio
import shlex

from app.services.sandbox.base import (
    ExecResult,
    SandboxError,
    SandboxHandle,
    SandboxProvider,
    SandboxSpec,
)


class DockerSandboxProvider(SandboxProvider):
    name = "docker"

    def __init__(self) -> None:
        import docker

        self._client = docker.from_env()
        self._lifetime_tasks: dict[str, asyncio.Task] = {}

    def _arm_lifetime_timer(self, container_name: str) -> None:
        """Task 93: host-side lifetime cap. The docker engine cannot stop a
        `sleep infinity` container on its own, so a watchdog force-removes it
        at SANDBOX_TIMEOUT_SECONDS even if the activity timeout never fires."""
        from app.core.config import settings

        async def _kill() -> None:
            await asyncio.sleep(settings.SANDBOX_TIMEOUT_SECONDS)
            try:
                await asyncio.to_thread(
                    self._client.containers.get(container_name).remove, force=True
                )
            except Exception:  # noqa: BLE001 - already gone
                pass

        old = self._lifetime_tasks.pop(container_name, None)
        if old and not old.done():
            old.cancel()
        self._lifetime_tasks[container_name] = asyncio.create_task(_kill())

    @staticmethod
    def container_name(run_id: str) -> str:
        return f"devorbyx-run-{run_id}"

    async def provision(self, spec: SandboxSpec) -> SandboxHandle:
        if not spec.user_id:
            raise SandboxError("Sandbox provisioning requires an authenticated user identity")

        def _create():
            try:
                self._client.containers.get(self.container_name(spec.run_id)).remove(force=True)
            except Exception:
                pass
            volumes = None
            if spec.workspace_dir:
                # Host-side clone bind-mounted read-write; the container itself
                # has no network, so all GitHub traffic stays host-side.
                volumes = {spec.workspace_dir: {"bind": "/workspace", "mode": "rw"}}
            return self._client.containers.run(
                spec.image,
                command=["sleep", "infinity"],
                name=self.container_name(spec.run_id),
                detach=True,
                network_mode="none",
                nano_cpus=int(spec.cpus * 1e9),
                mem_limit=f"{spec.memory_mb}m",
                pids_limit=spec.pids_limit,
                volumes=volumes,
                labels={
                    "devorbyx.sandbox": "run",
                    "devorbyx.run_id": spec.run_id,
                    "devorbyx.user_id": spec.user_id,
                },
                working_dir="/workspace",
            )

        container = await asyncio.to_thread(_create)
        # docker-py types name as str | None; containers.run always sets it.
        self._arm_lifetime_timer(str(container.name))
        return SandboxHandle(
            provider=self.name,
            name=container.name,
            run_id=spec.run_id,
            user_id=spec.user_id,
            labels={"image": spec.image},
        )

    async def exec(self, handle: SandboxHandle, command: str, timeout_s: int = 120) -> ExecResult:
        container = await asyncio.to_thread(self._client.containers.get, handle.name)

        async def _run() -> ExecResult:
            # GNU coreutils `timeout` kills ONLY the wrapped command's process;
            # the container init (sleep infinity) and sibling processes survive.
            wrapped = f"timeout -k 5 {int(timeout_s)} sh -c {shlex.quote(command)}"
            result = await asyncio.to_thread(
                container.exec_run, ["sh", "-c", wrapped], demux=True, workdir="/workspace"
            )
            stdout = (result.output[0] or b"").decode("utf-8", errors="replace")
            stderr = (result.output[1] or b"").decode("utf-8", errors="replace")
            exit_code = result.exit_code or 0
            # 124 = SIGTERM by timeout, 137 = SIGKILL by `timeout -k`.
            return ExecResult(
                exit_code=exit_code,
                stdout=stdout,
                stderr=stderr,
                timed_out=exit_code in (124, 137),
            )

        # Grace beyond the inner timeout so the kernel kill lands first.
        try:
            return await asyncio.wait_for(_run(), timeout=timeout_s + 30)
        except TimeoutError:
            # Watchdog for a wedged docker exec ONLY — never kill container
            # init (`sleep infinity`); teardown handles container lifecycle.
            return ExecResult(exit_code=-1, timed_out=True, stderr=f"command exceeded {timeout_s}s")

    async def teardown(self, handle: SandboxHandle) -> None:
        timer = self._lifetime_tasks.pop(handle.name, None)
        if timer and not timer.done():
            timer.cancel()
        try:
            container = await asyncio.to_thread(self._client.containers.get, handle.name)
        except Exception:
            return  # already gone — idempotent teardown

        def _remove():
            container.remove(force=True)

        await asyncio.to_thread(_remove)
