"""Task 99 — PR creation activity (publish side)."""

import json
import logging

import httpx
from temporalio import activity

from app.activities.run_gate_b import _DIFF_SCRIPT
from app.core.config import settings
from app.core.database import get_db_pool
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
            SELECT r.sandbox_id, r.branch_name,
                   repos.github_repo_id, repos.default_branch, repos.full_name
            FROM runs r JOIN repos ON repos.id = r.repo_id
            WHERE r.id = $1::uuid
            """,
            run_id,
        )
        if row is None:
            raise RuntimeError(f"Run {run_id} not found")
        sandbox_id = row["sandbox_id"]
        branch_name = row["branch_name"] or f"devorbit/run-{run_id[:8]}"
        default_branch = row["default_branch"] or "main"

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

    title = f"Agent changes for run {run_id[:8]}"
    payload = {
        "runId": run_id,
        "branchName": branch_name,
        "title": title,
        "body": f"Automated changes proposed by DevOrbyx (base: {default_branch}).",
        "files": files,
    }
    base_url = settings.WEB_APP_URL or "http://localhost:3000"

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
            await conn.execute(
                """
                INSERT INTO agent_event_logs (run_id, event_type, summary_text)
                VALUES ($1::uuid, 'pr_skipped', $2)
                """,
                run_id,
                f"PR skipped: {reason}"[:500],
            )
            return {"skipped": True, "reason": reason}
        if res.status_code == 200 and data.get("prUrl"):
            await conn.execute(
                "UPDATE runs SET pr_url=$2, pr_number=$3, updated_at=now() WHERE id=$1::uuid",
                run_id,
                data["prUrl"],
                int(data.get("prNumber") or 0),
            )
            await conn.execute(
                """
                INSERT INTO agent_event_logs (run_id, event_type, summary_text)
                VALUES ($1::uuid, 'pr_created', $2)
                """,
                run_id,
                json.dumps(data)[:500],
            )
            return {"pr_url": data["prUrl"], "pr_number": data.get("prNumber")}
        detail = str(data.get("error", res.text))[:300]
        await activity.logger.warning("PR creation failed: %s", detail)
        return {"skipped": True, "reason": f"create-pr failed: {detail}"}
