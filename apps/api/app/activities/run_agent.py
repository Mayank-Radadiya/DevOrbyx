"""Agent execution activities (Tasks 84/86): drive run_agent_loop inside the
run's sandbox, persisting an agent_event_logs row + run_snapshots row per step
and publishing progress to Redis Pub/Sub (Task 84's own responsibility; the
Epic 8 SSE relay is the consumer).
"""

from __future__ import annotations

import json
import logging
import uuid
from typing import Any

from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.database import get_db_pool
from app.services.agent_loop import (
    AgentBudgetExceededError,
    SandboxCommandTimeoutError,
    run_agent_loop,
)
from app.services.sandbox.base import SandboxHandle, get_sandbox_provider

logger = logging.getLogger(__name__)

NO_COMMIT_SHA = "no-commit-yet-00000000-0000-0000-0000-000000000000"[:40]


async def _publish_progress(run_id: str, payload: dict[str, Any]) -> None:
    """Fire-and-forget publish side of Task 84; consumer lands in Epic 8."""
    try:
        import redis.asyncio as aioredis

        client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
        try:
            await client.publish(f"runs:{run_id}", json.dumps(payload))
        finally:
            await client.aclose()
    except Exception as exc:  # noqa: BLE001 — progress must never kill a run
        logger.warning("redis publish failed for run %s: %s", run_id, exc)


async def _record_step(
    pool: Any,
    run_id: str,
    step_number: int,
    action: dict[str, Any],
    observation: str,
    raw_response: str,
) -> None:
    conn = await pool.acquire()
    try:
        async with conn.transaction():
            event_id = await conn.fetchval(
                "INSERT INTO agent_event_logs (run_id, event_type, summary_text)"
                " VALUES ($1, $2, $3) RETURNING id",
                uuid.UUID(run_id),
                "agent_step",
                f"{action.get('tool', 'done')} {action.get('args', {})}"[:500],
            )
            # Best-effort commit SHA; pre-first-commit workspaces use a placeholder.
            sha_row = await conn.fetchrow(
                "SELECT sandbox_id FROM runs WHERE id=$1", uuid.UUID(run_id)
            )
            sha = NO_COMMIT_SHA
            if sha_row and sha_row["sandbox_id"]:
                from app.services.sandbox.docker_provider import DockerSandboxProvider

                provider = DockerSandboxProvider()
                handle = SandboxHandle(
                    provider="docker", name=sha_row["sandbox_id"], run_id=run_id, user_id=""
                )
                res = await provider.exec(handle, "git rev-parse HEAD", timeout_s=15)
                if res.exit_code == 0 and res.stdout.strip():
                    sha = res.stdout.strip()[:40]

            await conn.execute(
                "INSERT INTO run_snapshots (event_id, run_id, step_number,"
                " repo_commit_sha, full_system_prompt, full_user_prompt,"
                " model_name, retrieved_rag_chunks, model_parameters,"
                " raw_llm_response)"
                " VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10)",
                event_id,
                uuid.UUID(run_id),
                step_number,
                sha,
                "agent-loop tool selection",
                json.dumps(action)[:100000],
                settings.RUN_PLAN_MODEL,
                json.dumps([]),
                json.dumps({"model": settings.RUN_PLAN_MODEL}),
                raw_response[:100000],
            )
    finally:
        await pool.release(conn)


@activity.defn(name="execute_agent_loop_activity")
async def execute_agent_loop_activity(
    run_id: str,
    repo_id: str,
    org_id: str,
    plan_payload: dict[str, Any],
    triggered_by_user_id: str | None,
    completed_steps: int = 0,
) -> dict[str, Any]:
    pool = await get_db_pool()
    conn = await pool.acquire()
    try:
        row = await conn.fetchrow("SELECT sandbox_id FROM runs WHERE id=$1", uuid.UUID(run_id))
    finally:
        await pool.release(conn)
    if not row or not row["sandbox_id"]:
        raise RuntimeError(f"Run {run_id} has no sandbox_id; provision first")

    provider = get_sandbox_provider()
    handle = SandboxHandle(
        provider=provider.name,
        name=row["sandbox_id"],
        run_id=run_id,
        user_id=triggered_by_user_id or "",
    )

    step_counter = {"n": completed_steps}

    async def on_step(idx: int, action: dict[str, Any], observation: str) -> None:
        n = step_counter["n"]
        step_counter["n"] += 1
        await _record_step(pool, run_id, n, action, observation, json.dumps(action))
        await _publish_progress(
            run_id,
            {
                "type": "step",
                "step": n,
                "tool": action.get("tool"),
                "observation": observation[:300],
            },
        )
        activity.heartbeat()

    try:
        result = await run_agent_loop(
            provider,
            handle,
            plan_payload,
            on_step=on_step,
            completed_steps=completed_steps,
        )
    except AgentBudgetExceededError:
        # Task 91: surface as typed non-retryable so the workflow can pause
        # and later resume from the completed-step count (Task 92).
        raise ApplicationError(
            f"steps_completed={step_counter['n']}",
            non_retryable=True,
            type="BudgetLimitExceeded",
        ) from None
    except SandboxCommandTimeoutError as exc:
        # Task 93: per-command timeout is fatal — the workflow tears down.
        raise ApplicationError(str(exc), non_retryable=True, type="SandboxCommandTimeout") from exc
    await _publish_progress(run_id, {"type": "loop_finished", **result})
    return result
