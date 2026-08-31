"""Task 97 — test/lint runner inside the run sandbox."""

from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.database import get_db_pool
from app.core.events import emit_event
from app.services.sandbox.base import SandboxHandle
from app.services.sandbox.docker_provider import DockerSandboxProvider


@activity.defn(name="run_tests_activity")
async def run_tests_activity(run_id: str) -> dict:
    """Execute the repo's configured test and lint commands in the sandbox.

    Raises a non-retryable TestsFailed application error (with captured output
    in the message) on the first failing or timed-out command — and also when
    NO commands are configured: PRD Section 4 bullet 8 makes the testing
    guardrail mandatory, so an unconfigured repo can never silently reach a PR.
    Maintainers configure commands, then hit Retry.
    """
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT r.sandbox_id, r.repo_id, repos.test_command, repos.lint_command
            FROM runs r JOIN repos ON repos.id = r.repo_id
            WHERE r.id = $1::uuid
            """,
            run_id,
        )
        if row is None:
            raise RuntimeError(f"Run {run_id} not found")

        sandbox_id = row["sandbox_id"]

        from app.activities.run_execution import workspace_dir_for
        from app.services.config_sync import resolve_effective_config

        repo_id_val: str | None = None
        try:
            if row["repo_id"]:
                repo_id_val = str(row["repo_id"])
        except (KeyError, IndexError):
            pass

        eff_config = await resolve_effective_config(
            repo_id=repo_id_val,
            repo_path=workspace_dir_for(run_id),
            pool=pool,
        )
        lint_cmd = eff_config.get("lint_command")
        test_cmd = eff_config.get("test_command")
        if lint_cmd is None:
            lint_cmd = row.get("lint_command") if hasattr(row, "get") else row["lint_command"]
        if test_cmd is None:
            test_cmd = row.get("test_command") if hasattr(row, "get") else row["test_command"]

        # PRD Section 4 bullet 8: lint/formatter gates the test suite.
        commands = [
            ("lint", lint_cmd),
            ("test", test_cmd),
        ]
        commands = [(kind, cmd) for kind, cmd in commands if cmd]

        if not commands:
            detail = (
                "Testing guardrail not satisfied: this repo has no lint/test "
                "commands configured. Set them under Repo Settings → Testing, "
                "then retry this run."
            )
            await emit_event(
                conn,
                event_type="tests_run",
                summary_text=f"[guardrail] {detail}",
                run_id=run_id,
            )
            await conn.execute(
                "UPDATE runs SET rejection_reason=$2, updated_at=now() WHERE id=$1::uuid",
                run_id,
                detail[:1000],
            )
            raise ApplicationError(detail[:300], non_retryable=True, type="TestsFailed")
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
            await emit_event(
                conn,
                event_type="tests_run",
                summary_text=f"{summary}\n{(res.stdout or '')[:400]}{(res.stderr or '')[:400]}",
                run_id=run_id,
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
