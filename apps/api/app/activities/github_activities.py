"""Task 186 — GitHub CI failure log extraction & truncation activities."""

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
