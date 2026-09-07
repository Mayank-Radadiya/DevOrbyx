"""Task 168 — GitHub issue comment activities.

One-way outbound status updates that let developers stay on GitHub instead of
watching Slack/DevOrbit: a single sticky comment is created on the source
issue when the run starts and then PATCHed (never chained into new comments)
as the run pauses for approval and reaches its terminal state.

Authentication always uses the repository's GitHub App installation token
(Task 51) resolved via orgs.github_installation_id — never a static PAT.
"""

import logging

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid
from app.services.github_auth import get_installation_access_token

logger = logging.getLogger("devorbyx.activities.github_comments")

GITHUB_API_BASE = "https://api.github.com"

_RUN_COMMENT_CONTEXT_QUERY = """
SELECT repos.full_name, orgs.github_installation_id, orgs.slug AS org_slug,
       issues.github_issue_number
FROM runs
JOIN repos ON repos.id = runs.repo_id
JOIN orgs ON orgs.id = repos.org_id
LEFT JOIN issues ON issues.id = runs.issue_id
WHERE runs.id = $1::uuid AND runs.repo_id = $2::uuid
"""

# HTTP origins we treat as "the issue vanished" rather than a failure:
# 404 = issue/comment deleted, 403 = issue locked or comments disabled.
_GHOST_HTTP_STATUSES = (403, 404)


def _github_headers(token: str) -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "DevOrbit-AI/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def _run_dashboard_link(org_slug: str, repo_id: str, run_id: str) -> str:
    """Direct link into the DevOrbit Next.js dashboard for this run."""
    base_url = (
        getattr(settings, "NEXT_PUBLIC_APP_URL", None)
        or getattr(settings, "WEB_APP_URL", None)
        or (
            "https://app.devorbit.io"
            if getattr(settings, "ENVIRONMENT", "") == "production"
            else "http://localhost:3000"
        )
    )
    return f"{base_url}/dashboard/{org_slug}/repos/{repo_id}/runs/{run_id}"


async def _resolve_comment_context(run_id: str, repo_id: str) -> dict:
    """Resolve GitHub repo/full_name/install + issue number + org slug for a run."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            _RUN_COMMENT_CONTEXT_QUERY,
            normalize_uuid(run_id),
            normalize_uuid(repo_id),
        )
    if not row:
        return {}
    return {
        "full_name": row["full_name"],
        "installation_id": row["github_installation_id"],
        "org_slug": row["org_slug"],
        "issue_number": row["github_issue_number"],
    }


def _with_run_link(body: str, context: dict, run_id: str, repo_id: str) -> str:
    """Append the live-run dashboard link unless the body already carries it."""
    if not context.get("org_slug"):
        return body
    link = (
        "\n\n[View live run dashboard]"
        f"({_run_dashboard_link(context['org_slug'], repo_id, run_id)})"
    )
    return body if link in body else body + link


@activity.defn(name="create_issue_comment_activity")
async def create_issue_comment_activity(
    run_id: str,
    repo_id: str,
    body: str,
    issue_number: int | None = None,
) -> dict:
    """POST a sticky status comment on the run's source GitHub issue.

    Returns {"comment_id": int} on success so the workflow can keep updating
    one comment. Returns {"skipped": True, ...} (never raises) when the run
    isn't tied to an issue, the org has no GitHub App installation, or the
    issue is locked/deleted.
    """
    context = await _resolve_comment_context(run_id, repo_id)
    issue_number = issue_number or context.get("issue_number")
    full_name = context.get("full_name")
    installation_id = context.get("installation_id")

    if not issue_number or issue_number <= 0 or not full_name or not installation_id:
        logger.info(
            "Skipping issue comment for run %s (issue_number=%s full_name=%s install=%s)",
            run_id,
            issue_number,
            full_name,
            bool(installation_id),
        )
        return {
            "skipped": True,
            "reason": "run has no GitHub issue, synthetic issue, or repo/install missing",
        }

    token = await get_installation_access_token(installation_id)
    if not token:
        return {"skipped": True, "reason": "GitHub App installation not configured"}

    text = _with_run_link(body, context, run_id, repo_id)
    url = f"{GITHUB_API_BASE}/repos/{full_name}/issues/{issue_number}/comments"
    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.post(url, headers=_github_headers(token), json={"body": text})
        except Exception as exc:  # noqa: BLE001 - network failure must not kill the run
            logger.warning("create issue comment failed for run %s: %s", run_id, exc)
            return {"skipped": True, "reason": f"network error: {exc}"}

    if res.status_code in _GHOST_HTTP_STATUSES:
        logger.warning(
            "issue #%s on %s locked or deleted (HTTP %d); skipping comment for run %s",
            issue_number,
            full_name,
            res.status_code,
            run_id,
        )
        return {"skipped": True, "reason": f"HTTP {res.status_code}: ghost issue"}

    if res.status_code != 201:
        raise ApplicationError(
            f"GitHub API returned HTTP {res.status_code} creating comment: {res.text[:200]}"
        )

    comment_id = res.json().get("id")
    logger.info("posted issue comment %s for run %s", comment_id, run_id)
    return {"comment_id": comment_id, "html_url": res.json().get("html_url")}


@activity.defn(name="update_issue_comment_activity")
async def update_issue_comment_activity(
    run_id: str,
    repo_id: str,
    comment_id: int,
    body: str,
) -> dict:
    """PATCH an existing issue comment (the sticky run-status comment).

    Locked/deleted issues are the normal mid-run hazard: the 403/404 is logged
    as a warning and swallowed so a ghost issue never fails the Temporal run.
    """
    context = await _resolve_comment_context(run_id, repo_id)
    full_name = context.get("full_name")
    installation_id = context.get("installation_id")

    if not full_name or not installation_id:
        return {"skipped": True, "reason": "repo context resolve failed"}

    token = await get_installation_access_token(installation_id)
    if not token:
        return {"skipped": True, "reason": "GitHub App installation not configured"}

    text = _with_run_link(body, context, run_id, repo_id)
    url = f"{GITHUB_API_BASE}/repos/{full_name}/issues/comments/{comment_id}"
    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.patch(url, headers=_github_headers(token), json={"body": text})
        except Exception as exc:  # noqa: BLE001 - network failure must not kill the run
            logger.warning("update issue comment failed for run %s: %s", run_id, exc)
            return {"skipped": True, "reason": f"network error: {exc}"}

    if res.status_code in _GHOST_HTTP_STATUSES:
        logger.warning(
            "issue comment %s locked or deleted (HTTP %d); skipping update for run %s",
            comment_id,
            res.status_code,
            run_id,
        )
        return {"skipped": True, "reason": f"HTTP {res.status_code}: ghost issue"}

    if res.status_code != 200:
        raise ApplicationError(
            f"GitHub API returned HTTP {res.status_code} updating comment: {res.text[:200]}"
        )

    return {"success": True, "comment_id": comment_id, "html_url": res.json().get("html_url")}
