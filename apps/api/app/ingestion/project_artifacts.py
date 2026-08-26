"""Task 58 — GitHub project artifact ingestion for the Project Brain.

Builds embedding-ready chunks for issues, pull requests, and commit messages
(chunk_type 'issue' / 'pr' / 'commit', file_path NULL) so Ask-Project can answer
questions about project history, not just source code.
"""

import logging
from typing import Any

import httpx

logger = logging.getLogger("devorbyx.ingestion.project_artifacts")

GITHUB_API_BASE = "https://api.github.com"

# Cost/time guardrail: at most this many chunks per artifact type per indexing run.
MAX_ARTIFACTS_PER_TYPE = 200


def build_artifact_chunks(
    issues: list[dict[str, Any]],
    pulls: list[dict[str, Any]],
    commits: list[dict[str, Any]],
    max_per_type: int = MAX_ARTIFACTS_PER_TYPE,
) -> list[dict[str, Any]]:
    """Converts raw GitHub API payloads into embeddable artifact chunks."""
    chunks: list[dict[str, Any]] = []

    for item in issues[:max_per_type]:
        # The /issues endpoint also returns PRs; those arrive via the pulls feed.
        if item.get("pull_request"):
            continue
        number = item.get("number")
        state = item.get("state", "open")
        title = (item.get("title") or "").strip()
        body = (item.get("body") or "").strip()
        text = f"Issue #{number} [{state}]: {title}"
        if body:
            text += f"\n\n{body}"
        chunks.append(
            {
                "file_path": None,
                "chunk_text": text,
                "entity_name": f"#{number}",
                "chunk_type": "issue",
                "html_url": item.get("html_url"),
            }
        )

    for item in pulls[:max_per_type]:
        number = item.get("number")
        state = item.get("state", "open")
        title = (item.get("title") or "").strip()
        body = (item.get("body") or "").strip()
        text = f"Pull Request #{number} [{state}]: {title}"
        if body:
            text += f"\n\n{body}"
        chunks.append(
            {
                "file_path": None,
                "chunk_text": text,
                "entity_name": f"#{number}",
                "chunk_type": "pr",
                "html_url": item.get("html_url"),
            }
        )

    for item in commits[:max_per_type]:
        sha = (item.get("sha") or "")[:7]
        message = ((item.get("commit") or {}).get("message") or "").strip()
        if not message:
            continue
        chunks.append(
            {
                "file_path": None,
                "chunk_text": f"Commit {sha}: {message}",
                "entity_name": sha,
                "chunk_type": "commit",
                "html_url": item.get("html_url"),
            }
        )

    return chunks


def _github_headers(token: str) -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


async def _fetch_paginated(
    client: httpx.AsyncClient,
    url: str,
    token: str,
    max_items: int,
) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    page = 1
    while len(items) < max_items:
        resp = await client.get(
            url,
            headers=_github_headers(token),
            params={"state": "all", "per_page": min(100, max_items - len(items)), "page": page},
        )
        resp.raise_for_status()
        batch = resp.json()
        if not batch:
            break
        items.extend(batch)
        page += 1
    return items[:max_items]


async def fetch_repo_issues(
    client: httpx.AsyncClient,
    repo_full_name: str,
    token: str,
    max_items: int = MAX_ARTIFACTS_PER_TYPE,
) -> list[dict[str, Any]]:
    return await _fetch_paginated(
        client, f"{GITHUB_API_BASE}/repos/{repo_full_name}/issues", token, max_items
    )


async def fetch_repo_pulls(
    client: httpx.AsyncClient,
    repo_full_name: str,
    token: str,
    max_items: int = MAX_ARTIFACTS_PER_TYPE,
) -> list[dict[str, Any]]:
    return await _fetch_paginated(
        client, f"{GITHUB_API_BASE}/repos/{repo_full_name}/pulls", token, max_items
    )


async def fetch_repo_commits(
    client: httpx.AsyncClient,
    repo_full_name: str,
    token: str,
    max_items: int = MAX_ARTIFACTS_PER_TYPE,
) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    page = 1
    while len(items) < max_items:
        resp = await client.get(
            f"{GITHUB_API_BASE}/repos/{repo_full_name}/commits",
            headers=_github_headers(token),
            params={"per_page": min(100, max_items - len(items)), "page": page},
        )
        resp.raise_for_status()
        batch = resp.json()
        if not batch:
            break
        items.extend(batch)
        page += 1
    return items[:max_items]
