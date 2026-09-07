"""Temporal activities for Epic 7 Run lifecycle (Tasks 67-71)."""

import json
import logging
from datetime import UTC, datetime
from typing import Any

from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.database import get_db_pool
from app.core.events import emit_event
from app.core.litellm import resolve_run_model
from app.ingestion.embedder import normalize_uuid
from app.retrieval.search import embed_query, search_repository
from app.schemas.run import RunWorkflowInput
from app.services.plan_generator import PLAN_SYSTEM_PROMPT, generate_work_plan

logger = logging.getLogger("devorbyx.activities.run_planning")

_PLAN_COMMIT_SHA_PLACEHOLDER = "plan-phase-no-commit-yet-00000000"  # ≤40 chars
_RAG_CHUNK_LIMIT = 8


async def _fetch_repo_context(repo_id: str) -> str:
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT full_name, default_branch, test_command, lint_command
            FROM repos
            WHERE id = $1::uuid
            """,
            normalize_uuid(repo_id),
        )
    if not row:
        return "Repository context unavailable."
    cmds = []
    if row.get("lint_command"):
        cmds.append(f"Lint: `{row['lint_command']}`")
    else:
        cmds.append("Lint: not configured")
    if row.get("test_command"):
        cmds.append(f"Tests: `{row['test_command']}`")
    else:
        cmds.append("Tests: not configured")
    return f"Repo {row['full_name']} (default branch: {row['default_branch']}). " + " ".join(cmds)


async def _build_plan_context(
    repo_id: str,
    org_id: str | None,
    title: str,
    body: str,
    run_id: str | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """Task 67 inputs: RAG chunks + No-Go Zones + Blast Radius limits for the prompt."""
    sections: list[str] = []
    rag_chunks: list[dict[str, Any]] = []

    # RAG retrieval (Project Brain) — best-effort, an empty index is normal.
    try:
        query = f"{title}\n{body[:2000]}"[:4000]
        vector = await embed_query(query, org_id=org_id)
        rag_chunks = await search_repository(repo_id, vector, limit=_RAG_CHUNK_LIMIT)
        if rag_chunks:
            rendered = "\n\n".join(
                f"[{c['file_path']}] (similarity {c['similarity']:.2f})\n"
                f"{(c['chunk_text'] or '')[:1200]}"
                for c in rag_chunks
            )
            sections.append(f"Relevant code from the indexed repository:\n{rendered}")
        else:
            sections.append("No indexed code chunks available for this repository yet.")
    except Exception as exc:  # noqa: BLE001 - planning must survive a dead index
        logger.warning("RAG retrieval failed for repo %s: %s", repo_id, exc)
        sections.append("Codebase retrieval unavailable for this plan.")

    # Guardrail context so the LLM can self-limit before Gate A runs.
    try:
        from app.activities.run_execution import workspace_dir_for
        from app.services.config_sync import resolve_effective_config

        target_workspace = workspace_dir_for(run_id) if run_id else None
        eff_config = await resolve_effective_config(repo_id=repo_id, repo_path=target_workspace)

        zones = eff_config.get("no_go_zones") or []
        if zones:
            sections.append(
                "FORBIDDEN No-Go Zone patterns (plans touching these are auto-rejected):\n"
                + "\n".join(f"- {z}" for z in zones)
            )
        limits = []
        if eff_config.get("max_files_changed") is not None:
            limits.append(f"- max files changed: {eff_config['max_files_changed']}")
        if eff_config.get("max_lines_changed") is not None:
            limits.append(f"- max lines changed: {eff_config['max_lines_changed']}")
        if limits:
            sections.append(
                "Blast Radius caps (exceeding them auto-rejects the plan):\n" + "\n".join(limits)
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Guardrail context fetch failed for repo %s: %s", repo_id, exc)

    return ("\n\n".join(sections) if sections else ""), rag_chunks


async def _persist_plan(
    run_id: str,
    plan_payload: dict[str, Any],
    meta: dict | None,
    event_type: str,
    actor_user_id: str | None,
    system_prompt: str,
    user_prompt: str,
    rag_chunks: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Write plan to runs, append agent_event_logs + run_snapshots row (Task 67)."""
    model_name = (meta or {}).get("model") or "fallback"
    raw_response = (meta or {}).get("raw_content") or json.dumps(plan_payload)
    prompt_tokens = int((meta or {}).get("prompt_tokens") or 0)
    completion_tokens = int((meta or {}).get("completion_tokens") or 0)
    cost_delta = 0.0  # LiteLLM spend tracking records authoritative cost proxy-side

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute(
                """
                UPDATE runs
                SET plan = $2::jsonb,
                    model_name = $3,
                    updated_at = now()
                WHERE id = $1::uuid
                """,
                normalize_uuid(run_id),
                json.dumps(plan_payload),
                model_name[:64],
            )

            event_payload = await emit_event(
                conn,
                event_type=event_type,
                summary_text=f"{plan_payload.get('summary', '')[:500]}",
                actor_id=actor_user_id,
                run_id=run_id,
                cost_delta=cost_delta,
            )
            event_id = event_payload.get("id")

            await conn.execute(
                """
                INSERT INTO run_snapshots (
                    event_id, run_id, step_number, repo_commit_sha,
                    full_system_prompt, full_user_prompt, retrieved_rag_chunks,
                    model_name, model_parameters, raw_llm_response
                )
                VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::jsonb, $8, $9::jsonb, $10)
                """,
                event_id,
                normalize_uuid(run_id),
                0,
                _PLAN_COMMIT_SHA_PLACEHOLDER,
                system_prompt,
                user_prompt,
                json.dumps(rag_chunks or []),
                model_name[:64],
                json.dumps(
                    {"prompt_tokens": prompt_tokens, "completion_tokens": completion_tokens}
                ),
                raw_response[:100_000],
            )

    return {"run_id": run_id, "plan": plan_payload, "model_name": model_name}


@activity.defn(name="record_run_event_activity")
async def record_run_event_activity(run_id: str, event_type: str, summary: str = "") -> dict:
    """Dedicated agent_event_logs event (T88/T91): gate passes, budget
    pause/resume — beyond the generic status_changed rows."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        payload = await emit_event(
            conn,
            event_type=event_type,
            summary_text=(summary or event_type)[:500],
            run_id=run_id,
        )
    return {"run_id": run_id, "event_id": payload.get("id")}


@activity.defn(name="update_run_status_activity")
async def update_run_status_activity(
    run_id: str,
    status: str,
    rejection_reason: str | None = None,
) -> dict[str, Any]:
    """Transition runs.status (and optionally record why); raises if row vanished."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        result = await conn.execute(
            """
            UPDATE runs
               SET status = $2,
                   rejection_reason = COALESCE($3, rejection_reason),
                   updated_at = now()
             WHERE id = $1::uuid
            """,
            normalize_uuid(run_id),
            status,
            rejection_reason,
        )
    if result == "UPDATE 0":
        raise ApplicationError(f"Run {run_id} not found", non_retryable=True)
    logger.info("Run %s status → %s", run_id, status)
    # Every transition publishes to agent_event_logs + Redis (Epic 8 feed);
    # emit_event is best-effort — a logging failure must not fail the run.
    try:
        async with pool.acquire() as conn:
            await emit_event(
                conn,
                event_type="status_changed",
                summary_text=(f"{status}" + (f" — {rejection_reason}" if rejection_reason else "")),
                run_id=run_id,
            )
    except Exception as exc:  # noqa: BLE001 - observability must not kill runs
        logger.warning("status event failed for run %s → %s: %s", run_id, status, exc)
    return {"run_id": run_id, "status": status}


@activity.defn(name="generate_work_plan_activity")
async def generate_work_plan_activity(
    run_id: str,
    repo_id: str,
    org_id: str,
    title: str,
    body: str,
    triggered_by_user_id: str | None = None,
) -> dict[str, Any]:
    """Generate the AI work plan and persist it with snapshot + event log."""
    from app.activities.run_execution import workspace_dir_for

    repo_context = await _fetch_repo_context(repo_id)
    extra_context, rag_chunks = await _build_plan_context(
        repo_id, org_id, title, body, run_id=run_id
    )
    user_prompt = (
        f"Issue title: {title}\n\nIssue body:\n{body}\n\nRepository context:\n{repo_context}"
        + (f"\n\n{extra_context}" if extra_context else "")
    )
    resolved_model = await resolve_run_model(
        org_id, repo_id, workspace_path=workspace_dir_for(run_id)
    )
    plan, meta = await generate_work_plan(
        title,
        body,
        repo_context,
        model_name=resolved_model,
        metadata={"run_id": run_id, "org_id": org_id, "repo_id": repo_id},
        extra_context=extra_context,
    )
    payload = plan.to_camel_payload()
    # Task 67: a missing testing_strategy never reaches persistence — the
    # generator raises PlanValidationError and the fallback plan carries one.

    return await _persist_plan(
        run_id=run_id,
        plan_payload=payload,
        meta=meta,
        event_type="plan_generated",
        actor_user_id=triggered_by_user_id,
        system_prompt=PLAN_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        rag_chunks=rag_chunks,
    )


@activity.defn(name="regenerate_work_plan_activity")
async def regenerate_work_plan_activity(
    run_id: str,
    repo_id: str,
    org_id: str,
    title: str,
    body: str,
    steering_instruction: str,
    editor_user_id: str,
) -> dict[str, Any]:
    """Regenerate plan honoring steering instruction; append plan_edit_history (Task 69)."""
    from app.activities.run_execution import workspace_dir_for

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT plan, plan_edit_history FROM runs WHERE id = $1::uuid",
            normalize_uuid(run_id),
        )
    raw_plan = (row or {}).get("plan")
    previous_plan = json.loads(raw_plan) if isinstance(raw_plan, str) else (raw_plan or {})
    raw_history = (row or {}).get("plan_edit_history")
    history = list(json.loads(raw_history) if isinstance(raw_history, str) else (raw_history or []))
    previous_summary = str(previous_plan.get("summary") or "")

    repo_context = await _fetch_repo_context(repo_id)
    extra_context, rag_chunks = await _build_plan_context(
        repo_id, org_id, title, body, run_id=run_id
    )
    user_prompt = (
        f"Issue title: {title}\n\nIssue body:\n{body}\n\nRepository context:\n{repo_context}"
        + (f"\n\n{extra_context}" if extra_context else "")
        + f"\n\nSteering instruction:\n{steering_instruction}"
    )
    plan, meta = await generate_work_plan(
        title,
        body,
        repo_context,
        steering_instruction=steering_instruction,
        previous_summary=previous_summary,
        model_name=await resolve_run_model(
            org_id, repo_id, workspace_path=workspace_dir_for(run_id)
        ),
        metadata={"run_id": run_id, "org_id": org_id, "repo_id": repo_id},
        extra_context=extra_context,
    )
    payload = plan.to_camel_payload()

    history.append(
        {
            "timestamp": datetime.now(UTC).isoformat(),
            "editorUserId": editor_user_id,
            "comment": steering_instruction,
            "changes": [],
        }
    )
    async with (await get_db_pool()).acquire() as conn:
        await conn.execute(
            """
            UPDATE runs SET plan_edit_history = $2::jsonb, updated_at = now()
            WHERE id = $1::uuid
            """,
            normalize_uuid(run_id),
            json.dumps(history),
        )

    out = await _persist_plan(
        run_id=run_id,
        plan_payload=payload,
        meta=meta,
        event_type="plan_regenerated",
        actor_user_id=editor_user_id,
        system_prompt=PLAN_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        rag_chunks=rag_chunks,
    )
    out["plan_edit_history"] = history
    return out


@activity.defn(name="get_gate_inputs_activity")
async def get_gate_inputs_activity(
    repo_id: str,
    run_id: str | None = None,
    workspace_path: str | None = None,
) -> dict[str, Any]:
    """Load No-Go Zone patterns + Blast Radius limits for a repo (Task 75/140 inputs).

    Prefers live .devorbit.yml parsed directly from the local cloned file system first,
    falling back to cached database rules.
    """
    from app.activities.run_execution import workspace_dir_for
    from app.services.config_sync import resolve_effective_config

    target_path = workspace_path
    if not target_path and run_id:
        target_path = workspace_dir_for(run_id)

    config = await resolve_effective_config(repo_id=repo_id, repo_path=target_path)
    return {
        "no_go_zones": config.get("no_go_zones") or [],
        "max_files_changed": config.get("max_files_changed"),
        "max_lines_changed": config.get("max_lines_changed"),
        "test_command": config.get("test_command"),
        "lint_command": config.get("lint_command"),
        "model_provider": config.get("model_provider"),
        "model_name": config.get("model_name"),
        "style_guide_paths": config.get("style_guide_paths", []),
        "source": config.get("source", "db"),
    }


@activity.defn(name="persist_gate_a_rejection_activity")
async def persist_gate_a_rejection_activity(
    run_id: str, violations: list[dict[str, Any]]
) -> dict[str, Any]:
    """Persist an auto-rejection: rejection_reason summary + plan.gateAViolations + event."""
    summary = f"Plan auto-rejected by Gate A: {len(violations)} violation(s)."
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT plan FROM runs WHERE id = $1::uuid", normalize_uuid(run_id)
        )
        raw_plan = (row or {}).get("plan")
        plan_payload: dict[str, Any] = (
            json.loads(raw_plan) if isinstance(raw_plan, str) else (raw_plan or {})
        )
        plan_payload["gateAViolations"] = violations
        await conn.execute(
            """
            UPDATE runs
            SET rejection_reason = $2,
                plan = $3::jsonb,
                updated_at = now()
            WHERE id = $1::uuid
            """,
            normalize_uuid(run_id),
            summary,
            json.dumps(plan_payload),
        )
        await emit_event(
            conn,
            event_type="gate_a_rejected",
            summary_text="; ".join(str(v.get("message", "")) for v in violations)[:500],
            run_id=run_id,
        )
    return {"run_id": run_id, "violations": violations}


def run_workflow_input_from_dict(raw: dict[str, Any]) -> RunWorkflowInput:
    """Tolerant converter for workflow payloads crossing the TS/Python boundary."""
    return RunWorkflowInput(
        run_id=str(raw.get("run_id") or raw.get("runId") or ""),
        repo_id=str(raw.get("repo_id") or raw.get("repoId") or ""),
        org_id=str(raw.get("org_id") or raw.get("orgId") or ""),
        triggered_by_user_id=raw.get("triggered_by_user_id") or raw.get("triggeredByUserId"),
        issue_id=raw.get("issue_id") or raw.get("issueId"),
        title=str(raw.get("title") or ""),
        body=str(raw.get("body") or ""),
        ci_failure_id=raw.get("ci_failure_id") or raw.get("ciFailureId"),
        is_synthetic=bool(raw.get("is_synthetic") or raw.get("isSynthetic")),
    )
