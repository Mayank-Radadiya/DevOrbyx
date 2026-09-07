"""Task 183 — auto-rebase activity: bring AI branches up to date on base movement.

Uses the GitHub update-branch API (PUT /repos/{owner}/{repo}/pulls/{number}
/update-branch), which merges the base into the branch. History is never
rewritten, so human commits cannot be overwritten and no force-push safety
check beyond this API-only path is required.

Conflict responses (409/422) are returned as graceful no-ops — advanced
conflict handoff belongs to Task 184.
"""

import logging
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.services.github_auth import get_installation_access_token

logger = logging.getLogger("devorbyx.activities.rebase")

GITHUB_API_BASE = "https://api.github.com"

# Conflict statuses from the update-branch endpoint: the branch cannot be
# cleanly updated (merge conflict) or is already up to date. Both are no-ops.
_CONFLICT_STATUSES = (409, 422)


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
        return {"status": "conflict", "pr_number": pr_number, "branch_name": branch_name}
    raise ApplicationError(
        f"GitHub API returned HTTP {res.status_code} updating PR #{pr_number} branch: "
        f"{res.text[:200]}"
    )
