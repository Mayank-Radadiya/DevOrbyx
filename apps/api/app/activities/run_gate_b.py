"""Stage 7 activities (Tasks 87-89): collect actual sandbox diff + Rogue Agent Rollback."""

from __future__ import annotations

import json
import logging
import uuid

from temporalio import activity

from app.activities.run_execution import teardown_sandbox_activity
from app.core.database import get_db_pool
from app.core.events import emit_event
from app.services.sandbox.base import SandboxHandle
from app.services.sandbox.docker_provider import DockerSandboxProvider

logger = logging.getLogger(__name__)

# Well-known empty-tree SHA — lets `git diff --cached <base>` work in a repo
# that has no commits yet.
EMPTY_TREE_SHA = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"

_DIFF_SCRIPT = f"""
cd /workspace 2>/dev/null || exit 9
# Fail-closed: production sandboxes have the repo cloned, but an empty
# workspace still must be diffable — self-init so nothing escapes the gate.
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git init -q && git config user.email agent@devorbyx.dev && git config user.name devorbyx-agent
fi
git add -A >/dev/null 2>&1
BASE=$(git rev-parse --verify HEAD 2>/dev/null) || BASE={EMPTY_TREE_SHA}
echo "---FILES---"
git diff --cached --no-renames --name-only "$BASE" 2>/dev/null
echo "---STAT---"
git diff --cached --no-renames --shortstat "$BASE" 2>/dev/null
"""


async def _exec_in_sandbox(sandbox_id: str, command: str, timeout_s: int = 30):
    provider = DockerSandboxProvider()
    handle = SandboxHandle(provider="docker", name=sandbox_id, run_id="", user_id="")
    return await provider.exec(handle, command, timeout_s=timeout_s)


@activity.defn(name="collect_sandbox_diff_activity")
async def collect_sandbox_diff_activity(run_id: str) -> dict:
    """Read the ACTUAL executed diff from the sandbox (Task 87).

    Runs git inside the container; never consults the plan.
    """
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow("SELECT sandbox_id FROM runs WHERE id = $1", run_id)
    sandbox_id = row["sandbox_id"] if row else None
    if not sandbox_id:
        return {"has_diff": False, "changed_files": [], "shortstat": "", "reason": "no sandbox"}

    result = await _exec_in_sandbox(sandbox_id, _DIFF_SCRIPT)
    if result.exit_code == 8:
        return {"has_diff": False, "changed_files": [], "shortstat": "", "reason": "no git repo"}
    if result.exit_code not in (0,):
        return {
            "has_diff": False,
            "changed_files": [],
            "shortstat": "",
            "reason": f"git failed exit {result.exit_code}: {result.stderr[:200]}",
        }

    out = result.stdout or ""
    try:
        files_part = out.split("---FILES---", 1)[1].split("---STAT---", 1)[0]
        stat_part = out.split("---STAT---", 1)[1]
    except IndexError:
        return {
            "has_diff": False,
            "changed_files": [],
            "shortstat": "",
            "reason": "unparsable output",
        }

    changed_files = [ln.strip() for ln in files_part.splitlines() if ln.strip()]
    shortstat = stat_part.strip().splitlines()[0] if stat_part.strip() else ""
    return {
        "has_diff": True,
        "changed_files": changed_files,
        "shortstat": shortstat,
        "sandbox_id": sandbox_id,
    }


@activity.defn(name="persist_gate_b_rejection_activity")
async def persist_gate_b_rejection_activity(run_id: str, violations: list[dict]) -> dict:
    """Persist Gate B violations: rejection_reason + plan.gateBViolations + event log."""
    pool = await get_db_pool()
    messages = "; ".join(str(v.get("message", "")) for v in violations)[:500]
    summary = f"Rogue Agent Rollback: Gate B found {len(violations)} violation(s)."
    async with pool.acquire() as conn:
        async with conn.transaction():
            row = await conn.fetchrow("SELECT plan FROM runs WHERE id = $1 FOR UPDATE", run_id)
            if row is None:
                raise RuntimeError(f"Run {run_id} not found")
            plan = row["plan"]
            if isinstance(plan, str):
                plan = json.loads(plan) if plan else {}
            plan = dict(plan or {})
            plan["gateBViolations"] = violations
            await conn.execute(
                "UPDATE runs SET rejection_reason = $2, plan = $3::jsonb WHERE id = $1",
                run_id,
                summary,
                json.dumps(plan),
            )
            await emit_event(
                conn,
                event_type="gate_b_rejected",
                summary_text=messages,
                run_id=run_id,
            )
    return {"persisted": True, "violations": len(violations)}


@activity.defn(name="rogue_agent_rollback_activity")
async def rogue_agent_rollback_activity(run_id: str, org_id: str) -> dict:
    """Full Rogue Agent Rollback (Task 89): teardown sandbox, notify, flip status.

    Branch deletion / PR closing happen host-side once Stage 10 introduces PR
    creation; at this point nothing has been pushed, so rollback = sandbox
    teardown + maintainer notification + terminal paused status. The workflow
    sets runs.status itself so ordering stays explicit there.
    """
    # 1. Tear down the sandbox unconditionally.
    torn = await teardown_sandbox_activity(run_id)

    # 1b. Tasks 89: delete the remote branch / close any PR via Octokit
    #     (web internal API). Best-effort — never masks the rollback.
    from app.activities.run_execution import cleanup_run_branch_activity

    cleaned = await cleanup_run_branch_activity(run_id)

    # 2. Notify the triggering user, falling back to an org owner. The
    #    notifications activity REQUIRES a user_id — it does not resolve one.
    #    Best-effort: must not mask the rollback itself.
    try:
        pool = await get_db_pool()
        async with pool.acquire() as conn:
            recipient = await conn.fetchval(
                "SELECT triggered_by_user_id FROM runs WHERE id = $1",
                uuid.UUID(run_id),
            )
            if not recipient:
                recipient = await conn.fetchval(
                    "SELECT user_id FROM org_memberships"
                    " WHERE org_id = $1 AND role = 'owner' LIMIT 1",
                    uuid.UUID(org_id),
                )
        from app.activities.notifications import send_in_app_notification_activity

        await send_in_app_notification_activity(
            {
                "user_id": str(recipient) if recipient else None,
                "org_id": org_id,
                "type": "error",
                "title": "Rogue agent rollback triggered",
                "message": (
                    f"Run {run_id} was rolled back: the executed diff violated "
                    "repo guardrails (Gate B)."
                ),
                "action_url": f"/runs/{run_id}",
            }
        )
    except Exception as exc:  # noqa: BLE001
        activity.logger.warning("rollback notification failed for run %s: %s", run_id, exc)

    return {
        "rolled_back": True,
        "torn_down": torn.get("torn_down"),
        "branch_cleanup": cleaned,
        "run_id": run_id,
    }
