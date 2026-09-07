"""Task 183 — auto-rebase activity: bring AI branches up to date on base movement.

Uses the GitHub update-branch API (PUT /repos/{owner}/{repo}/pulls/{number}
/update-branch), which merges the base into the branch. History is never
rewritten, so human commits cannot be overwritten and no force-push safety
check beyond this API-only path is required.

Conflict responses (409/422) carry `http_status` so the workflow can chain
`mark_conflict_handoff` (Task 184): the run pauses with
`paused_conflict_handoff`, conflicting files ride in `runs.rejection_reason`
as `CONFLICT_FILES::<json-array>::<message>`, and maintainers are notified.
"""

import json
import logging
import uuid
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.database import get_db_pool
from app.services.github_auth import get_installation_access_token

logger = logging.getLogger("devorbyx.activities.rebase")

GITHUB_API_BASE = "https://api.github.com"

# Conflict statuses from the update-branch endpoint: the branch cannot be
# cleanly updated (merge conflict) or is already up to date. Both are no-ops.
_CONFLICT_STATUSES = (409, 422)

# Task 184: conflicting files ride in runs.rejection_reason — no new column.
CONFLICT_PREFIX = "CONFLICT_FILES::"


def _encode_conflict_files(files: list[str], branch: str, pr_number: int, http_status: int) -> str:
    msg = (
        f"Auto-rebase of branch {branch} (PR #{pr_number}) hit a merge conflict "
        f"(HTTP {http_status}). Resolve locally, then mark resolved."
    )
    return f"{CONFLICT_PREFIX}{json.dumps(files)}::{msg}"


def _decode_conflict_files(reason: str | None) -> list[str]:
    if not reason or not reason.startswith(CONFLICT_PREFIX):
        return []
    try:
        return json.loads(reason[len(CONFLICT_PREFIX):].split("::", 1)[0])
    except Exception:
        return []


def _github_headers(token: str) -> dict[str, str]:
    return {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "DevOrbit-AutoRebase/1.0",
        "Authorization": f"Bearer {token}",
    }


@activity.defn(name="update_branch_activity")
async def update_branch_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Merges the moved base branch into one AI branch via the update-branch API."""
    repo_full_name = str(payload.get("repo_full_name") or "")
    branch_name = str(payload.get("branch_name") or "")
    try:
        pr_number = int(payload.get("pr_number") or 0)
    except (TypeError, ValueError):
        pr_number = 0
    installation_id = payload.get("installation_id")

    if not repo_full_name or not branch_name or pr_number <= 0:
        return {"status": "skipped", "reason": "missing repo, branch, or PR number"}

    token = await get_installation_access_token(installation_id)
    if not token:
        return {"status": "skipped", "reason": "no GitHub App installation"}

    headers = _github_headers(token)
    pr_url = f"{GITHUB_API_BASE}/repos/{repo_full_name}/pulls/{pr_number}"

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            pr_res = await client.get(pr_url, headers=headers)
        except Exception as exc:
            logger.error(
                "Network failure fetching PR #%d of %s: %s", pr_number, repo_full_name, exc
            )
            raise ApplicationError(f"Network error fetching PR #{pr_number}: {exc}") from exc

    if pr_res.status_code == 404:
        return {"status": "skipped", "reason": "PR not found"}
    if pr_res.status_code != 200:
        raise ApplicationError(
            f"GitHub API returned HTTP {pr_res.status_code} fetching PR #{pr_number}: "
            f"{pr_res.text[:200]}"
        )

    pr = pr_res.json()
    if pr.get("state") != "open" or pr.get("merged"):
        return {"status": "skipped", "reason": "PR not open"}
    head = pr.get("head") or {}
    if head.get("ref") != branch_name:
        return {"status": "skipped", "reason": "PR head moved off AI branch"}
    head_sha = str(head.get("sha") or "")

    # expected_head_sha pins the merge to the head we just verified, so a
    # concurrent human push aborts instead of racing us.
    update_body: dict[str, Any] = {"expected_head_sha": head_sha} if head_sha else {}

    async with httpx.AsyncClient(timeout=60.0) as client:
        try:
            res = await client.put(f"{pr_url}/update-branch", headers=headers, json=update_body)
        except Exception as exc:
            logger.error(
                "Network failure updating PR #%d of %s: %s", pr_number, repo_full_name, exc
            )
            raise ApplicationError(f"Network error updating PR #{pr_number} branch: {exc}") from exc

    if res.status_code in (200, 201, 202):
        logger.info(
            "Rebased %s#%d (%s) onto moved base (HTTP %d)",
            repo_full_name,
            pr_number,
            branch_name,
            res.status_code,
        )
        return {"status": "updated", "pr_number": pr_number, "branch_name": branch_name}
    if res.status_code in _CONFLICT_STATUSES:
        logger.info(
            "Rebase of %s#%d skipped: update-branch returned HTTP %d (conflict): %s",
            repo_full_name,
            pr_number,
            res.status_code,
            res.text[:200],
        )
        return {
            "status": "conflict",
            "pr_number": pr_number,
            "branch_name": branch_name,
            "http_status": res.status_code,
        }
    raise ApplicationError(
        f"GitHub API returned HTTP {res.status_code} updating PR #{pr_number} branch: "
        f"{res.text[:200]}"
    )


@activity.defn(name="mark_conflict_handoff")
async def mark_conflict_handoff(payload: dict[str, Any]) -> dict[str, Any]:
    """Pauses the run with paused_conflict_handoff, stores files, notifies maintainers."""
    run_id = str(payload.get("run_id") or "")
    org_id = str(payload.get("org_id") or "")
    repo_id = str(payload.get("repo_id") or "")
    repo_full_name = str(payload.get("repo_full_name") or "")
    branch_name = str(payload.get("branch_name") or "")
    try:
        pr_number = int(payload.get("pr_number") or 0)
    except (TypeError, ValueError):
        pr_number = 0
    installation_id = payload.get("installation_id")
    try:
        http_status = int(payload.get("http_status") or 0)
    except (TypeError, ValueError):
        http_status = 0

    if not run_id or not org_id or not repo_id or not repo_full_name or pr_number <= 0:
        return {"status": "skipped", "reason": "missing run, org, repo, or PR number"}

    files: list[str] = []
    token = await get_installation_access_token(installation_id)
    if token:
        try:
            files_url = (
                f"{GITHUB_API_BASE}/repos/{repo_full_name}"
                f"/pulls/{pr_number}/files?per_page=100"
            )
            async with httpx.AsyncClient(timeout=30.0) as client:
                files_res = await client.get(files_url, headers=_github_headers(token))
            if files_res.status_code == 200:
                entries = files_res.json()
                if isinstance(entries, list):
                    files = [
                        str(entry.get("filename") or "")
                        for entry in entries
                        if isinstance(entry, dict) and entry.get("filename")
                    ]
            else:
                logger.info(
                    "Conflict-handoff files fetch for %s#%d returned HTTP %d; "
                    "continuing without file list",
                    repo_full_name,
                    pr_number,
                    files_res.status_code,
                )
        except Exception as exc:
            logger.warning(
                "Conflict-handoff files fetch failed for %s#%d: %s",
                repo_full_name,
                pr_number,
                exc,
            )
            files = []

    reason = _encode_conflict_files(files, branch_name, pr_number, http_status)

    pool = await get_db_pool()
    run_uuid = uuid.UUID(run_id) if len(run_id) == 36 else run_id
    async with pool.acquire() as conn:
        await conn.execute(
            "UPDATE runs SET status='paused_conflict_handoff', rejection_reason=$2, "
            "updated_at=NOW() WHERE id=$1",
            run_uuid,
            reason,
        )
        # Notify org owners/maintainers (shape copied from webhook_activities).
        # Best-effort: must not mask the handoff itself.
        try:
            org_uuid = uuid.UUID(org_id) if len(org_id) == 36 else org_id
            org_row = await conn.fetchrow(
                "SELECT slug FROM orgs WHERE id = $1",
                org_uuid,
            )
            org_slug = org_row["slug"] if org_row else None
            if org_slug:
                action_url = f"/dashboard/{org_slug}/repos/{repo_id}/runs/{run_id}"
            else:
                logger.warning(
                    "Conflict-handoff found no slug for org %s; "
                    "falling back to org id in link",
                    org_id,
                )
                action_url = f"/dashboard/orgs/{org_id}/repos/{repo_id}/runs/{run_id}"
            members = await conn.fetch(
                """
                SELECT user_id FROM org_memberships
                WHERE org_id = $1 AND role IN ('owner', 'maintainer')
                """,
                org_uuid,
            )
            if files:
                msg = (
                    f"Auto-rebase of branch {branch_name} (PR #{pr_number}) hit a merge "
                    f"conflict ({len(files)} files: {', '.join(files[:5])}). "
                    "Resolve locally, then mark resolved."
                )
            else:
                msg = (
                    f"Auto-rebase of branch {branch_name} (PR #{pr_number}) hit a merge "
                    "conflict. Resolve locally, then mark resolved."
                )
            for member in members:
                await conn.execute(
                    """
                    INSERT INTO notifications (
                        id, user_id, org_id, type, title, message,
                        action_url, is_read, created_at
                    )
                    VALUES ($1, $2, $3, 'warning', $4, $5, $6, FALSE, NOW())
                    """,
                    uuid.uuid4(),
                    member["user_id"],
                    org_uuid,
                    "Rebase conflict needs you",
                    msg,
                    action_url,
                )
        except Exception as notif_err:
            logger.warning(
                "Failed to send conflict-handoff notification for run %s: %s",
                run_id,
                notif_err,
            )

    return {
        "status": "handoff_created",
        "run_id": run_id,
        "pr_number": pr_number,
        "branch_name": branch_name,
        "conflicting_files": files,
    }
