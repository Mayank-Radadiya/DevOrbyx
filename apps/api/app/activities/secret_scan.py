"""Temporal Activities for push-event secret scanning (Epic 23, Task 130).

Trusted background workflows call these to fetch commit diffs, run the
deterministic scanner, persist findings, and fan out critical alerts.
"""

import logging
from typing import Any

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid
from app.security.secret_scanner import MAX_DIFF_CHARS, SecretFinding, scan_diff
from app.services.github_auth import get_installation_access_token

logger = logging.getLogger("devorbyx.activities.secret_scan")

GITHUB_DIFF_ACCEPT = "application/vnd.github.v3.diff"


@activity.defn(name="fetch_commit_diff_activity")
async def fetch_commit_diff_activity(
    repo_full_name: str,
    commit_sha: str,
    installation_id: int | None = None,
) -> dict[str, Any]:
    """Fetches the raw unified diff for one commit via the GitHub API.

    Returns {"diff": str, "skipped": bool}: oversized diffs (> MAX_DIFF_CHARS)
    are reported as skipped rather than scanned, per governance memory limits.
    """
    logger.info("Fetching diff for commit %s in %s", commit_sha[:12], repo_full_name)

    token = await get_installation_access_token(installation_id)
    headers = {
        "Accept": GITHUB_DIFF_ACCEPT,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "DevOrbit-SecretScan/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    url = f"https://api.github.com/repos/{repo_full_name}/commits/{commit_sha}"

    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
        try:
            res = await client.get(url, headers=headers)
        except Exception as exc:
            logger.error("HTTP network failure fetching commit diff from %s: %s", url, exc)
            raise ApplicationError(
                f"Network error fetching commit {commit_sha} diff: {exc}"
            ) from exc

    if res.status_code == 404:
        logger.warning("Commit %s not found in %s; skipping scan", commit_sha[:12], repo_full_name)
        return {"diff": "", "skipped": True}
    if res.status_code != 200:
        raise ApplicationError(
            f"GitHub API returned HTTP {res.status_code} fetching commit {commit_sha} diff"
        )

    # Governance: refuse to buffer/scan massive diffs (OOM guard).
    if len(res.text) > MAX_DIFF_CHARS:
        logger.warning(
            "Commit %s diff too large to scan (%d chars); skipping", commit_sha[:12], len(res.text)
        )
        return {"diff": "", "skipped": True}

    return {"diff": res.text, "skipped": False}


@activity.defn(name="scan_diff_activity")
async def scan_diff_activity(diff_text: str) -> list[dict[str, Any]]:
    """Runs the deterministic secret scanner over the added lines of a diff."""
    findings: list[SecretFinding] = scan_diff(diff_text)
    logger.info("Secret scan complete: %d finding(s)", len(findings))
    return [
        {
            "file_path": f.file_path,
            "line_number": f.line_number,
            "secret_type": f.secret_type,
            "hint": f.hint,
        }
        for f in findings
    ]


@activity.defn(name="persist_leaked_secrets_activity")
async def persist_leaked_secrets_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Inserts scan findings into leaked_secrets (raw values are never persisted).

    Conflicts (same repo/file/line/type already recorded) are ignored so an
    already-triaged finding is never duplicated or reopened.
    """
    org_id = normalize_uuid(str(payload["org_id"]))
    repo_id = normalize_uuid(str(payload["repo_id"]))
    commit_sha = str(payload["commit_sha"])
    findings: list[dict[str, Any]] = payload.get("findings", [])

    pool = await get_db_pool()
    if pool is None:
        raise ApplicationError("Database pool unavailable")

    inserted = 0
    async with pool.acquire() as conn:
        for finding in findings:
            result = await conn.execute(
                """
                INSERT INTO leaked_secrets (
                    org_id, repo_id, commit_sha, file_path, line_number,
                    secret_type, secret_hint
                )
                VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7)
                ON CONFLICT (repo_id, file_path, line_number, secret_type) DO NOTHING
                """,
                org_id,
                repo_id,
                commit_sha,
                finding["file_path"],
                int(finding["line_number"]),
                finding["secret_type"],
                finding.get("hint"),
            )
            inserted += result == "INSERT 0 1"

    logger.info(
        "Persisted %d new leaked-secret finding(s) for %s (%d scanned)",
        inserted,
        payload.get("repo_full_name", repo_id),
        len(findings),
    )
    return {"inserted": inserted, "scanned": len(findings)}


@activity.defn(name="dispatch_secret_alert_activity")
async def dispatch_secret_alert_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Fans a `secret.leaked` event out to every subscribed org webhook.

    Delivery itself (HMAC signing, retries, SSRF checks) is owned by the
    Next.js internal dispatch endpoint / Task 127 pipeline.
    """
    web_base_url = (
        getattr(settings, "NEXT_PUBLIC_APP_URL", None)
        or getattr(settings, "WEB_APP_URL", None)
        or (
            "https://app.devorbit.io"
            if getattr(settings, "ENVIRONMENT", "") == "production"
            else "http://localhost:3000"
        )
    ).rstrip("/")

    endpoint = f"{web_base_url}/api/internal/webhooks/dispatch"
    headers = {
        "X-Internal-Secret": settings.require_internal_api_secret(),
        "Content-Type": "application/json",
    }
    body = {
        "orgId": payload["org_id"],
        "eventType": "secret.leaked",
        "payload": {
            "event": "secret.leaked",
            "commit": payload["commit_sha"],
            "repo_full_name": payload.get("repo_full_name", ""),
            "count": payload.get("count", 0),
            "findings": payload.get("findings", []),
        },
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.post(endpoint, headers=headers, json=body)
        except Exception as exc:
            logger.error("Network failure dispatching secret.leaked webhooks: %s", exc)
            raise ApplicationError(
                f"Network error dispatching secret.leaked webhooks: {exc}"
            ) from exc

    if res.status_code != 200:
        raise ApplicationError(
            f"Internal webhook dispatch API returned HTTP {res.status_code}: {res.text[:200]}"
        )

    result = res.json()
    logger.info("secret.leaked dispatched: %s", result)
    return {"matched": result.get("matched", 0), "delivered": result.get("delivered", 0)}
