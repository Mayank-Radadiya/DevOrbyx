"""Task 186 — GitHub CI failure log extraction & truncation activities."""

import inspect
import logging
import re
from typing import Any

import httpx
from temporalio import activity

from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid
from app.services.github_auth import get_installation_access_token

logger = logging.getLogger("devorbyx.activities.github_activities")

GITHUB_API_BASE = "https://api.github.com"
ERROR_LINE_PATTERN = re.compile(
    r"\b(error|failed|failure|fatal|exception|panic|traceback)\b",
    re.IGNORECASE,
)


def truncate_ci_logs(
    raw_logs: str,
    max_lines: int = 500,
    context_lines: int = 20,
    tail_lines: int = 100,
) -> str:
    """Truncate large CI logs down to targeted error boundaries and tail.

    Prevents blowing the LLM context window while preserving the failure
    root cause, stack traces, and exit summaries.
    """
    if not raw_logs:
        return ""

    lines = raw_logs.splitlines()
    if len(lines) <= max_lines:
        return raw_logs.strip()

    # 1. Locate all error keyword line indices
    error_indices = [i for i, line in enumerate(lines) if ERROR_LINE_PATTERN.search(line)]

    # If no error keywords found, fallback to the last max_lines
    if not error_indices:
        tail = lines[-max_lines:]
        omitted = len(lines) - max_lines
        return (
            f"... [ DevOrbit: omitted {omitted} lines; showing last {max_lines} lines ] ...\n"
            + "\n".join(tail)
        ).strip()

    # 2. Build ranges around error lines and log tail
    ranges: list[list[int]] = []
    for idx in error_indices:
        start = max(0, idx - context_lines)
        end = min(len(lines) - 1, idx + context_lines)
        ranges.append([start, end])

    effective_tail = min(tail_lines, max_lines)
    ranges.append([max(0, len(lines) - effective_tail), len(lines) - 1])

    # 3. Merge overlapping ranges
    ranges.sort(key=lambda r: r[0])
    merged: list[list[int]] = []
    curr = ranges[0]
    for nxt in ranges[1:]:
        if nxt[0] <= curr[1] + 1:
            curr[1] = max(curr[1], nxt[1])
        else:
            merged.append(curr)
            curr = nxt
    merged.append(curr)

    # 4. Prune if total lines exceed max_lines, preserving later error regions & tail
    total_lines = sum(e - s + 1 for s, e in merged)
    while total_lines > max_lines and len(merged) > 1:
        first = merged[0]
        excess = total_lines - max_lines
        length = first[1] - first[0] + 1
        if length <= excess:
            total_lines -= length
            merged.pop(0)
        else:
            first[0] += excess
            total_lines -= excess
            break

    if len(merged) == 1 and total_lines > max_lines:
        merged[0][0] = merged[0][1] - max_lines + 1

    # 5. Build output with omission markers
    output: list[str] = []
    last_end = -1
    for start, end in merged:
        if start > 0 and last_end == -1:
            output.append(f"... [ DevOrbit: omitted lines 1–{start} ] ...")
        elif last_end != -1 and start > last_end + 1:
            output.append(f"... [ DevOrbit: omitted lines {last_end + 2}–{start} ] ...")
        output.extend(lines[start : end + 1])
        last_end = end

    if last_end < len(lines) - 1:
        output.append(f"... [ DevOrbit: omitted trailing {len(lines) - 1 - last_end} lines ] ...")

    return "\n".join(output).strip()


def _github_headers(token: str) -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "DevOrbit-AI/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


@activity.defn(name="extract_ci_failure_logs_activity")
async def extract_ci_failure_logs_activity(
    repo_id: str,
    external_run_id: str,
    log_url: str | None = None,
) -> dict[str, Any]:
    """Download and truncate raw CI logs for a failed GitHub check or workflow run.

    Gracefully catches 404 and 410 statuses if logs have expired or are inaccessible.
    """
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        repo_row = await conn.fetchrow(
            """
            SELECT repos.full_name, orgs.github_installation_id
            FROM repos
            JOIN orgs ON orgs.id = repos.org_id
            WHERE repos.id = $1::uuid
            """,
            normalize_uuid(repo_id),
        )

    if not repo_row or not repo_row["full_name"]:
        return {
            "success": False,
            "error": f"Repository {repo_id} not found",
            "status": 404,
            "logs": "",
        }

    full_name = repo_row["full_name"]
    installation_id = repo_row["github_installation_id"]
    token = await get_installation_access_token(installation_id) if installation_id else ""

    headers = _github_headers(token)
    raw_logs = ""
    job_name = ""

    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
        try:
            if external_run_id.startswith("workflow_run:"):
                run_id = external_run_id.replace("workflow_run:", "")
                # Query jobs in the workflow run
                jobs_url = f"{GITHUB_API_BASE}/repos/{full_name}/actions/runs/{run_id}/jobs"
                jobs_res = await client.get(jobs_url, headers=headers)
                if jobs_res.status_code in (404, 410):
                    return {
                        "success": False,
                        "error": "CI workflow logs have expired or are inaccessible (HTTP 404/410)",
                        "status": jobs_res.status_code,
                        "logs": "",
                    }

                failed_job_id = None
                if jobs_res.status_code == 200:
                    jobs_data = jobs_res.json().get("jobs", [])
                    failed_job = next(
                        (j for j in jobs_data if j.get("conclusion") == "failure"),
                        jobs_data[0] if jobs_data else None,
                    )
                    if failed_job:
                        failed_job_id = failed_job.get("id")
                        job_name = failed_job.get("name", "")

                if failed_job_id:
                    job_log_url = (
                        f"{GITHUB_API_BASE}/repos/{full_name}/actions/jobs/{failed_job_id}/logs"
                    )
                    log_res = await client.get(job_log_url, headers=headers)
                    if log_res.status_code in (404, 410):
                        return {
                            "success": False,
                            "error": "CI job logs have expired or are inaccessible (HTTP 404/410)",
                            "status": log_res.status_code,
                            "logs": "",
                        }
                    if log_res.status_code == 200:
                        raw_logs = log_res.text

            elif external_run_id.startswith("check_run:"):
                check_run_id = external_run_id.replace("check_run:", "")
                check_url = f"{GITHUB_API_BASE}/repos/{full_name}/check-runs/{check_run_id}"
                check_res = await client.get(check_url, headers=headers)
                if check_res.status_code in (404, 410):
                    return {
                        "success": False,
                        "error": "Check run logs have expired or are inaccessible (HTTP 404/410)",
                        "status": check_res.status_code,
                        "logs": "",
                    }
                if check_res.status_code == 200:
                    check_data = check_res.json()
                    job_name = check_data.get("name", "")
                    output = check_data.get("output", {}) or {}
                    parts = []
                    if check_data.get("name"):
                        parts.append(f"Check Run: {check_data['name']}")
                    if output.get("title"):
                        parts.append(f"Title: {output['title']}")
                    if output.get("summary"):
                        parts.append(f"Summary:\n{output['summary']}")
                    if output.get("text"):
                        parts.append(f"Output:\n{output['text']}")

                    raw_logs = "\n\n".join(parts)

        except Exception as exc:
            logger.warning("Error fetching CI logs from GitHub for %s: %s", external_run_id, exc)
            return {
                "success": False,
                "error": f"Failed to retrieve CI logs: {exc}",
                "status": 500,
                "logs": "",
            }

    if not raw_logs and log_url:
        raw_logs = f"CI failure reference: {log_url}"

    if not raw_logs:
        return {
            "success": False,
            "error": "No CI log output could be found",
            "status": 404,
            "logs": "",
        }

    truncated = truncate_ci_logs(raw_logs, max_lines=500)
    return {
        "success": True,
        "logs": truncated,
        "job_name": job_name,
        "original_lines": len(raw_logs.splitlines()),
        "truncated_lines": len(truncated.splitlines()),
    }


@activity.defn(name="update_ci_failure_status_activity")
async def update_ci_failure_status_activity(ci_failure_id: str, status: str) -> dict[str, Any]:
    """Transition ci_failures status (e.g. 'fixing' -> 'resolved')."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE ci_failures
            SET status = $2,
                updated_at = now()
            WHERE id = $1::uuid
            """,
            normalize_uuid(ci_failure_id),
            status,
        )
    return {"ci_failure_id": ci_failure_id, "status": status}


CLARIFICATION_MARKER = "<!-- devorbit-clarification-request -->"


def format_clarification_comment(
    initial_response: str = "",
    missing_information: list[str] | None = None,
) -> str:
    """Formats a standardized clarification request comment for low-quality issues (Task 199)."""
    missing = [m.strip() for m in (missing_information or []) if m.strip()]
    if missing:
        missing_bullets = "\n".join(f"- {item}" for item in missing)
        return (
            f"{CLARIFICATION_MARKER}\n"
            "Thanks for opening this issue! To help our AI (and human maintainers) resolve this, "
            "could you provide the following details:\n\n"
            f"{missing_bullets}\n\n"
            "Providing a minimal reproduction repository, error logs, or environment details "
            "helps us investigate and resolve this much faster."
        )
    if initial_response and (
        "reproduction" in initial_response.lower() or "details" in initial_response.lower()
    ):
        return f"{CLARIFICATION_MARKER}\n{initial_response.strip()}"

    return (
        f"{CLARIFICATION_MARKER}\n"
        "Thanks for opening this! To help our AI (and human maintainers) resolve this, "
        "could you provide a reproduction repository or error logs?"
    )


@activity.defn(name="get_repo_config_activity")
async def get_repo_config_activity(repo_id: str) -> dict[str, Any]:
    """Fetches the authoritative .devorbit.yml configuration for a repository (Task 199)."""
    from app.services.config_sync import resolve_effective_config

    try:
        cfg = await resolve_effective_config(repo_id)
        return {
            "auto_request_clarification": bool(cfg.get("auto_request_clarification", False)),
            "config": cfg,
        }
    except Exception as exc:
        logger.warning("Failed to resolve effective config for repo %s: %s", repo_id, exc)
        return {
            "auto_request_clarification": False,
            "config": {},
            "error": str(exc),
        }


@activity.defn(name="post_issue_clarification_comment_activity")
async def post_issue_clarification_comment_activity(
    repo_id: str,
    org_id: str,
    issue_number: int,
    comment_body: str,
    installation_id: int | None = None,
    repo_full_name: str | None = None,
    suggested_labels: list[str] | None = None,
) -> dict[str, Any]:
    """Posts a polite clarification request comment on low-quality issues via GitHub App (Task 199).

    Loop Prevention:
    Checks if a clarification request comment has already been posted on this issue to prevent
    duplicate comments if webhooks fire multiple times.

    Issue State Preservation:
    Explicitly ensures the issue is never closed or modified in state.
    """
    logger.info(
        "Starting post_issue_clarification_comment_activity for repo_id=%s, issue=#%d",
        repo_id,
        issue_number,
    )

    resolved_repo_name = repo_full_name
    resolved_installation_id = installation_id

    # Fallback to database resolution if repo metadata is omitted
    if not resolved_repo_name or not resolved_installation_id:
        try:
            pool = await get_db_pool()
            if pool:
                async with pool.acquire() as conn:
                    row = await conn.fetchrow(
                        """
                        SELECT r.full_name, o.github_installation_id
                        FROM repos r
                        JOIN orgs o ON r.org_id = o.id
                        WHERE r.id = $1::uuid
                        """,
                        normalize_uuid(repo_id),
                    )
                    if row:
                        if not resolved_repo_name:
                            resolved_repo_name = row["full_name"]
                        if not resolved_installation_id and row["github_installation_id"]:
                            try:
                                resolved_installation_id = int(row["github_installation_id"])
                            except (ValueError, TypeError):
                                pass
        except Exception as db_err:
            logger.warning("Could not resolve repo/installation metadata from DB: %s", db_err)

    if not resolved_repo_name or not resolved_installation_id:
        logger.warning(
            "Cannot post clarification: missing repo_full_name (%s) or installation_id (%s)",
            resolved_repo_name,
            resolved_installation_id,
        )
        return {
            "status": "skipped",
            "reason": "missing_repo_metadata",
            "repo_id": repo_id,
            "issue_number": issue_number,
        }

    from app.core.config import settings

    web_base_url = (
        getattr(settings, "NEXT_PUBLIC_APP_URL", None)
        or getattr(settings, "WEB_APP_URL", None)
        or (
            "https://app.devorbit.io"
            if getattr(settings, "ENVIRONMENT", "") == "production"
            else "http://localhost:3000"
        )
    ).rstrip("/")

    endpoint = f"{web_base_url}/api/internal/github/issues/triage"
    headers = {
        "X-Internal-Secret": settings.require_internal_api_secret(),
        "Content-Type": "application/json",
    }
    payload = {
        "installation_id": resolved_installation_id,
        "repo_full_name": resolved_repo_name,
        "issue_number": issue_number,
        "initial_response": comment_body,
        "suggested_labels": suggested_labels or ["needs-info"],
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.post(endpoint, headers=headers, json=payload)
        except Exception as exc:
            logger.error("HTTP network failure calling issue triage publisher: %s", exc)
            return {
                "status": "error",
                "reason": f"network_error: {exc}",
                "issue_number": issue_number,
            }

    if res.status_code != 200:
        logger.error(
            "Internal GitHub issue triage API returned HTTP %d for %s#%d: %s",
            res.status_code,
            resolved_repo_name,
            issue_number,
            res.text[:300],
        )
        return {
            "status": "error",
            "reason": f"HTTP {res.status_code}: {res.text[:200]}",
            "issue_number": issue_number,
        }

    raw_data = res.json()
    result_data = (await raw_data) if inspect.iscoroutine(raw_data) else raw_data
    is_skipped = bool(result_data.get("idempotent_skipped"))
    return {
        "status": "skipped" if is_skipped else "published",
        "reason": "already_commented" if is_skipped else "comment_posted",
        "repo_full_name": resolved_repo_name,
        "issue_number": issue_number,
        "comment_id": result_data.get("comment_id"),
        "comment_created": result_data.get("comment_created", False),
        "issue_state": "open",
        "response": result_data,
    }
