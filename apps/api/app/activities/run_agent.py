"""Agent execution activities (Tasks 84/86): drive run_agent_loop inside the
run's sandbox, persisting an agent_event_logs row + run_snapshots row per step
via emit_event (insert + Redis publish feed the Epic 8 SSE relay).
"""

from __future__ import annotations

import json
import logging
import uuid
from typing import Any

from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.activities.byok_activities import resolve_execution_byok
from app.core.config import settings
from app.core.database import get_db_pool
from app.core.events import emit_event
from app.core.litellm import resolve_run_model
from app.retrieval.search import embed_query, search_repository
from app.services.agent_loop import (
    AgentBudgetExceededError,
    ByokProviderError,
    SandboxCommandTimeoutError,
    run_agent_loop,
)
from app.services.sandbox.base import SandboxHandle, get_sandbox_provider
from app.services.tools import co_authored_trailer

logger = logging.getLogger(__name__)

NO_COMMIT_SHA = "no-commit-yet-00000000-0000-0000-0000-000000000000"[:40]


async def _record_step(
    pool: Any,
    run_id: str,
    step_number: int,
    action: dict[str, Any],
    observation: str,
    context: dict[str, Any],
) -> None:
    conn = await pool.acquire()
    try:
        async with conn.transaction():
            if action.get("parse_error"):
                kind, detail = "llm_parse_error", str(action.get("error", ""))[:200]
            elif action.get("done"):
                kind, detail = "done", str(action.get("summary", ""))
            else:
                kind, detail = str(action.get("tool", "step")), json.dumps(action.get("args", {}))
            event_payload = await emit_event(
                conn,
                event_type="agent_step",
                summary_text=f"{kind} {detail}"[:500],
                run_id=run_id,
            )
            event_id = event_payload.get("id")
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

            # Task 107 fidelity: store the real system/user prompts, conversation,
            # RAG excerpts, resolved model and raw LLM output (planning-phase parity).
            model_name = str(context.get("model") or settings.RUN_PLAN_MODEL)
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
                context.get("system_prompt") or "agent-loop tool selection",
                json.dumps(context.get("messages", []))[:100000],
                model_name[:64],
                json.dumps(context.get("rag_chunks", [])),
                # Task 107: params mirror the actual LiteLLM request (see
                # agent_loop.snapshot_context), not a hand-copied stub.
                json.dumps(context.get("model_parameters") or {"model": model_name}),
                (context.get("raw_response") or json.dumps(action))[:100000],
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
    clarification_answer: str | None = None,
) -> dict[str, Any]:
    pool = await get_db_pool()
    conn = await pool.acquire()
    try:
        row = await conn.fetchrow(
            "SELECT r.sandbox_id, r.model_name, r.repo_id, p.org_id AS org_id,"
            " u.github_id AS approver_github_id,"
            " u.github_username AS approver_github_username"
            " FROM runs r"
            " JOIN repos p ON p.id = r.repo_id"
            " LEFT JOIN users u ON u.id = r.approved_by_user_id"
            " WHERE r.id=$1",
            uuid.UUID(run_id),
        )
    finally:
        await pool.release(conn)
    if not row or not row["sandbox_id"]:
        raise RuntimeError(f"Run {run_id} has no sandbox_id; provision first")

    from app.activities.run_execution import workspace_dir_for

    resolved_model = await resolve_run_model(
        str(row["org_id"]) if row["org_id"] else None,
        str(row["repo_id"]),
        explicit=str(row["model_name"]) if row["model_name"] else None,
        workspace_path=workspace_dir_for(run_id),
    )

    # Task 163: flag BYOK executions so cost dashboards skip them (platform
    # bears no token cost). Key material stays in worker memory only.
    _byok_org = str(row["org_id"]) if row["org_id"] else None
    _, _byok_key = await resolve_execution_byok(_byok_org, resolved_model)
    if _byok_key:
        _flag_conn = await pool.acquire()
        try:
            await _flag_conn.execute(
                "UPDATE runs SET is_byok_execution = TRUE WHERE id=$1::uuid",
                uuid.UUID(run_id),
            )
        finally:
            await pool.release(_flag_conn)
        logger.info("Run %s flagged as BYOK execution", run_id)

    provider = get_sandbox_provider()
    handle = SandboxHandle(
        provider=provider.name,
        name=row["sandbox_id"],
        run_id=run_id,
        user_id=triggered_by_user_id or "",
    )

    step_counter = {"n": completed_steps}

    # Task 85: attribute agent commits to the human approver via the
    # Co-authored-by trailer; omit when no approver exists rather than
    # writing a blank attribution.
    co_author_trailer: str | None = None
    if row["approver_github_username"]:
        email = (
            f"{row['approver_github_id']}+{row['approver_github_username']}"
            "@users.noreply.github.com"
        )
        co_author_trailer = co_authored_trailer(row["approver_github_username"], email)

    async def on_step(
        idx: int, action: dict[str, Any], observation: str, context: dict[str, Any]
    ) -> None:
        n = step_counter["n"]
        step_counter["n"] += 1
        await _record_step(pool, run_id, n, action, observation, context)
        activity.heartbeat()

    # Task 85: search_codebase hits Project-Brain semantic retrieval (Task 59)
    # first; the loop falls back to literal grep when RAG has no hits.
    _rag_org = str(row["org_id"]) if row["org_id"] else None
    _rag_repo = row["repo_id"]

    async def rag_search_fn(query: str) -> list[dict[str, Any]]:
        vector = await embed_query(query[:2000], org_id=_rag_org)
        return await search_repository(_rag_repo, vector, limit=8)

    try:
        result = await run_agent_loop(
            provider,
            handle,
            plan_payload,
            on_step=on_step,
            completed_steps=completed_steps,
            model_name=resolved_model,
            llm_metadata={
                "run_id": run_id,
                "org_id": str(row["org_id"]) if row["org_id"] else None,
                "repo_id": str(row["repo_id"]),
            },
            co_authored_by=co_author_trailer,
            rag_search_fn=rag_search_fn,
            clarification_answer=clarification_answer,
        )
    except AgentBudgetExceededError:
        # Task 91: surface as typed non-retryable so the workflow can pause
        # and later resume from the completed-step count (Task 92).
        raise ApplicationError(
            f"steps_completed={step_counter['n']}",
            non_retryable=True,
            type="BudgetLimitExceeded",
        ) from None
    except ByokProviderError as exc:
        # Task 163: tenant key rejected — typed non-retryable so the workflow
        # records a clean user-facing error instead of crashing the worker.
        # Key material never leaves this message (provider status + body only).
        raise ApplicationError(
            str(exc)[:300],
            non_retryable=True,
            type="ByokProviderError",
        ) from None
    except SandboxCommandTimeoutError as exc:
        # Task 93: per-command timeout is fatal — the workflow tears the sandbox down.
        raise ApplicationError(str(exc), non_retryable=True, type="SandboxCommandTimeout") from exc
    if result.get("clarifying_question"):
        # Task 193: agent asked for help — typed non-retryable so the workflow
        # pauses at paused_awaiting_clarification instead of continuing.
        question = str(result["clarifying_question"])[:500]
        conn = await pool.acquire()
        try:
            await emit_event(
                conn,
                event_type="clarifying_question_asked",
                summary_text=question[:500],
                run_id=run_id,
            )
        finally:
            await pool.release(conn)
        raise ApplicationError(question, non_retryable=True, type="ClarifyingQuestionAsked")
    conn = await pool.acquire()
    try:
        await emit_event(
            conn,
            event_type="agent_loop_completed",
            summary_text=json.dumps(result)[:500],
            run_id=run_id,
        )
    finally:
        await pool.release(conn)
    return result
