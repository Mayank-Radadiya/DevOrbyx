"""Task 97 — test/lint runner inside the run sandbox."""

from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.database import get_db_pool
from app.services.sandbox.base import SandboxHandle
from app.services.sandbox.docker_provider import DockerSandboxProvider


@activity.defn(name="run_tests_activity")
async def run_tests_activity(run_id: str) -> dict:
    """Execute the repo's configured test and lint commands in the sandbox.

    Returns {'skipped': True} when no commands are configured. Raises a
    non-retryable TestsFailed application error (with captured output in the
    message) on the first failing or timed-out command.
    """
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT r.sandbox_id, repos.test_command, repos.lint_command
            FROM runs r JOIN repos ON repos.id = r.repo_id
            WHERE r.id = $1::uuid
            """,
            run_id,
        )
        if row is None:
            raise RuntimeError(f"Run {run_id} not found")

        sandbox_id = row["sandbox_id"]
        commands = [
            ("test", row["test_command"]),
            ("lint", row["lint_command"]),
        ]
        commands = [(kind, cmd) for kind, cmd in commands if cmd]

        if not commands:
            return {"skipped": True, "output": ""}
        if not sandbox_id:
            raise RuntimeError("Run has no sandbox to execute tests in")

        provider = DockerSandboxProvider()
        handle = SandboxHandle(provider="docker", name=sandbox_id, run_id=run_id, user_id="")
        timeout_s = 600  # per-command default (Task 97)

        output_parts: list[str] = []
        for kind, command in commands:
            res = await provider.exec(handle, f"cd /workspace && {command}", timeout_s=timeout_s)
            summary = f"[{kind}] exit={res.exit_code} timed_out={res.timed_out}"
            output_parts.append(summary)
            await conn.execute(
                """
                INSERT INTO agent_event_logs (run_id, event_type, summary_text, actor_id,
                                              cost_delta)
                VALUES ($1::uuid, 'tests_run', $2, NULL, 0.0)
                """,
                run_id,
                f"{summary}\n{(res.stdout or '')[:400]}{(res.stderr or '')[:400]}",
            )
            if res.timed_out or res.exit_code != 0:
                detail = (
                    f"{kind} command failed "
                    f"(exit={res.exit_code}, timed_out={res.timed_out}): "
                    f"{command}\n{(res.stdout or '')[:200]}{(res.stderr or '')[:200]}"
                )
                await conn.execute(
                    "UPDATE runs SET rejection_reason=$2, updated_at=now() WHERE id=$1::uuid",
                    run_id,
                    detail[:1000],
                )
                raise ApplicationError(detail[:300], non_retryable=True, type="TestsFailed")

        return {"passed": True, "output": "\n".join(output_parts)}
