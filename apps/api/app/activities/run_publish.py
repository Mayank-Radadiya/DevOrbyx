"""Task 99 — PR creation activity (publish side)."""

import json
import logging

import httpx
from temporalio import activity

from app.activities.run_gate_b import _DIFF_SCRIPT
from app.core.config import settings
from app.core.database import get_db_pool
from app.core.events import emit_event
from app.services.sandbox.base import SandboxHandle
from app.services.sandbox.docker_provider import DockerSandboxProvider

logger = logging.getLogger(__name__)


@activity.defn(name="create_pr_activity")
async def create_pr_activity(run_id: str, repo_id: str) -> dict:
    """Build the changed-file payload from the sandbox and ask the web app to
    open the PR via its internal route. Skips gracefully when the org has no
    GitHub App installation."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT r.sandbox_id, r.branch_name, r.plan,
                   repos.github_repo_id, repos.default_branch, repos.full_name,
                   repos.slug AS repo_slug, orgs.slug AS org_slug,
                   i.title AS issue_title
            FROM runs r
            JOIN repos ON repos.id = r.repo_id
            JOIN orgs ON orgs.id = repos.org_id
            LEFT JOIN issues i ON i.id = r.issue_id
            WHERE r.id = $1::uuid
            """,
            run_id,
        )
        if row is None:
            raise RuntimeError(f"Run {run_id} not found")
        sandbox_id = row["sandbox_id"]
        branch_name = row["branch_name"] or f"devorbit/run-{run_id[:8]}"
        default_branch = row["default_branch"] or "main"

    # Task 99: PR body must carry the AI-generated summary, the approved plan,
    # a link back to the DevOrbyx run, and the test results.
    plan = row.get("plan") if isinstance(row.get("plan"), dict) else {}
    test_lines: list[str] = []
    async with pool.acquire() as conn:
        ev_rows = await conn.fetch(
            """
            SELECT summary_text FROM agent_event_logs
            WHERE run_id = $1::uuid AND event_type = 'tests_run'
            ORDER BY created_at DESC LIMIT 4
            """,
            run_id,
        )
    for ev in reversed(ev_rows):
        first_line = (ev["summary_text"] or "").splitlines()[0] if ev["summary_text"] else ""
        if first_line:
            test_lines.append(f"- `{first_line}`")
    testing_section = "\n".join(test_lines) or "- No test output recorded."

    base_url = (
        getattr(settings, "NEXT_PUBLIC_APP_URL", None)
        or getattr(settings, "WEB_APP_URL", None)
        or (
            "https://app.devorbit.io"
            if getattr(settings, "ENVIRONMENT", "") == "production"
            else "http://localhost:3000"
        )
    )
    org_slug = row.get("org_slug") or "-"
    repo_slug = row.get("repo_slug") or "-"
    run_link = f"{base_url}/dashboard/{org_slug}/repos/{repo_slug}/runs/{run_id}"

    plan_steps = plan.get("steps") or []
    plan_bullets = (
        "\n".join(f"- {str(s.get('description', ''))[:200]}" for s in plan_steps[:10])
        or "- (plan unavailable)"
    )

    body = (
        "## 🤖 DevOrbyx automated pull request\n\n"
        f"**AI-generated summary:** {str(plan.get('summary') or 'n/a')[:500]}\n\n"
        "**Approved plan:**\n"
        f"{plan_bullets}\n\n"
        "**Testing strategy:** "
        f"{str(plan.get('testingStrategy') or plan.get('testing_strategy') or 'n/a')[:300]}\n\n"
        "**Test results:**\n"
        f"{testing_section}\n\n"
        f"**DevOrbyx run:** [{run_id[:8]}]({run_link})\n\n"
        "---\n"
        f"Automated changes proposed by DevOrbyx against `{default_branch}`."
    )

    # Collect changed files from the sandbox (same script as Gate B).
    files: list[dict] = []
    if sandbox_id:
        provider = DockerSandboxProvider()
        handle = SandboxHandle(provider="docker", name=sandbox_id, run_id=run_id, user_id="")
        script = _DIFF_SCRIPT.replace("exit 9", "exit 0")
        result = await provider.exec(handle, script, timeout_s=60)
        if result.exit_code == 0 and "---FILES---" in result.stdout:
            parts = result.stdout.split("---FILES---")[1].split("---STAT---")
            changed = [line.strip() for line in parts[0].splitlines() if line.strip()]
            for path in changed[:50]:
                try:
                    content = await provider.read_file(handle, f"/workspace/{path}")
                    files.append({"path": path, "content": content[:100_000]})
                except Exception as exc:  # noqa: BLE001 - best-effort file read
                    logger.warning("could not read %s: %s", path, exc)

    # Task 99: PR title derived from the issue; plan summary as fallback.
    title_source = (
        str(row.get("issue_title") or "").strip() or str(plan.get("summary") or "").strip()
    )
    title = (
        f"devorbit: {title_source[:57]}…"
        if len(title_source) > 57
        else (
            f"devorbit: {title_source}" if title_source else f"Agent changes for run {run_id[:8]}"
        )
    )
    payload = {
        "runId": run_id,
        "branchName": branch_name,
        "title": title,
        "body": body,
        "files": files,
    }

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            res = await client.post(
                f"{base_url}/api/internal/repos/{repo_id}/create-pr",
                json=payload,
                headers={"X-Internal-Secret": settings.INTERNAL_API_SECRET},
            )
            data = res.json() if res.status_code != 204 else {}
    except Exception as exc:  # noqa: BLE001 - PR failure must not kill the run
        logger.warning("PR creation request failed: %s", exc)
        return {"skipped": True, "reason": f"create-pr error: {exc}"}

    async with pool.acquire() as conn:
        if res.status_code == 200 and data.get("skipped"):
            reason = data.get("reason", "skipped")
            await emit_event(
                conn,
                event_type="pr_skipped",
                summary_text=f"PR skipped: {reason}"[:500],
                run_id=run_id,
            )
            return {"skipped": True, "reason": reason}
        if res.status_code == 200 and data.get("prUrl"):
            await conn.execute(
                "UPDATE runs SET pr_url=$2, pr_number=$3, updated_at=now() WHERE id=$1::uuid",
                run_id,
                data["prUrl"],
                int(data.get("prNumber") or 0),
            )
            await emit_event(
                conn,
                event_type="pr_created",
                summary_text=json.dumps(data)[:500],
                run_id=run_id,
            )
            return {"pr_url": data["prUrl"], "pr_number": data.get("prNumber")}
        detail = str(data.get("error", res.text))[:300]
        await activity.logger.warning("PR creation failed: %s", detail)
        return {"skipped": True, "reason": f"create-pr failed: {detail}"}
