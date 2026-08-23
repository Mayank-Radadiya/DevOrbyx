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
            return self._client.containers.run(
                spec.image,
                command=["sleep", "infinity"],
                name=self.container_name(spec.run_id),
                detach=True,
                network_mode="none",
                nano_cpus=int(spec.cpus * 1e9),
                mem_limit=f"{spec.memory_mb}m",
                pids_limit=spec.pids_limit,
                labels={
                    "devorbyx.sandbox": "run",
                    "devorbyx.run_id": spec.run_id,
                    "devorbyx.user_id": spec.user_id,
                },
                working_dir="/workspace",
            )

        container = await asyncio.to_thread(_create)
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
            result = await asyncio.to_thread(
                container.exec_run, ["sh", "-c", command], demux=True, workdir="/workspace"
            )
            stdout = (result.output[0] or b"").decode("utf-8", errors="replace")
            stderr = (result.output[1] or b"").decode("utf-8", errors="replace")
            return ExecResult(exit_code=result.exit_code or 0, stdout=stdout, stderr=stderr)

        try:
            return await asyncio.wait_for(_run(), timeout=timeout_s)
        except TimeoutError:
            # Kill in-flight exec processes so a hanging command cannot pin the
            # container forever (Task 93 relies on this).
            await asyncio.to_thread(
                container.exec_run,
                ["sh", "-c", "pkill -9 -f 'sleep infinity' >/dev/null 2>&1 || true"],
            )
            return ExecResult(exit_code=-1, timed_out=True, stderr=f"command exceeded {timeout_s}s")

    async def teardown(self, handle: SandboxHandle) -> None:
        try:
            container = await asyncio.to_thread(self._client.containers.get, handle.name)
        except Exception:
            return  # already gone — idempotent teardown

        def _remove():
            container.remove(force=True)

        await asyncio.to_thread(_remove)
