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
from app.schemas.run import RunWorkflowInput
from app.services.plan_generator import PLAN_SYSTEM_PROMPT, generate_work_plan

logger = logging.getLogger("devorbyx.activities.run_planning")

_PLAN_COMMIT_SHA_PLACEHOLDER = "plan-phase-no-commit-yet-00000000"  # ≤40 chars


async def _fetch_repo_context(repo_id: str) -> str:
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT full_name, default_branch
            FROM repos
            WHERE id = $1::uuid
            """,
            normalize_uuid(repo_id),
        )
    if not row:
        return "Repository context unavailable."
    return f"Repo {row['full_name']} (default branch: {row['default_branch']})."


async def _persist_plan(
    run_id: str,
    plan_payload: dict[str, Any],
    meta: dict | None,
    event_type: str,
    actor_user_id: str | None,
    system_prompt: str,
    user_prompt: str,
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
                json.dumps([]),
                model_name[:64],
                json.dumps(
                    {"prompt_tokens": prompt_tokens, "completion_tokens": completion_tokens}
                ),
                raw_response[:100_000],
            )

    return {"run_id": run_id, "plan": plan_payload, "model_name": model_name}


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
    repo_context = await _fetch_repo_context(repo_id)
    user_prompt = (
        f"Issue title: {title}\n\nIssue body:\n{body}\n\nRepository context:\n{repo_context}"
    )
    resolved_model = await resolve_run_model(org_id, repo_id)
    plan, meta = await generate_work_plan(
        title,
        body,
        repo_context,
        model_name=resolved_model,
        metadata={"run_id": run_id, "org_id": org_id, "repo_id": repo_id},
    )
    payload = plan.to_camel_payload()

    if not payload.get("testingStrategy"):
        # Task 67 acceptance: testing_strategy must ALWAYS be populated.
        payload["testingStrategy"] = (
            "Run the repository test suite against each step's touched files."
        )
        plan.testing_strategy = payload["testingStrategy"]

    return await _persist_plan(
        run_id=run_id,
        plan_payload=payload,
        meta=meta,
        event_type="plan_generated",
        actor_user_id=triggered_by_user_id,
        system_prompt=PLAN_SYSTEM_PROMPT,
        user_prompt=user_prompt,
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
    user_prompt = (
        f"Issue title: {title}\n\nIssue body:\n{body}\n\nRepository context:\n{repo_context}\n\n"
        f"Steering instruction:\n{steering_instruction}"
    )
    plan, meta = await generate_work_plan(
        title,
        body,
        repo_context,
        steering_instruction=steering_instruction,
        previous_summary=previous_summary,
        model_name=await resolve_run_model(org_id, repo_id),
        metadata={"run_id": run_id, "org_id": org_id, "repo_id": repo_id},
    )
    payload = plan.to_camel_payload()
    if not payload.get("testingStrategy"):
        payload["testingStrategy"] = (
            "Run the repository test suite against each step's touched files."
        )
        plan.testing_strategy = payload["testingStrategy"]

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
    )
    out["plan_edit_history"] = history
    return out


@activity.defn(name="get_gate_inputs_activity")
async def get_gate_inputs_activity(repo_id: str) -> dict[str, Any]:
    """Load No-Go Zone patterns + Blast Radius limits for a repo (Task 75 inputs)."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        zone_rows = await conn.fetch(
            """
            SELECT file_pattern FROM no_go_zones
            WHERE repo_id = $1::uuid
            ORDER BY created_at ASC
            """,
            normalize_uuid(repo_id),
        )
        rule = await conn.fetchrow(
            """
            SELECT max_files_changed, max_lines_changed FROM blast_radius_rules
            WHERE repo_id = $1::uuid
            """,
            normalize_uuid(repo_id),
        )
    return {
        "no_go_zones": [r["file_pattern"] for r in zone_rows],
        "max_files_changed": rule["max_files_changed"] if rule else None,
        "max_lines_changed": rule["max_lines_changed"] if rule else None,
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
    )
