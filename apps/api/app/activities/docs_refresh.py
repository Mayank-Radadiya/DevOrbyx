"""Temporal Activities for docs drift refresh (Epic 26, Task 190).

Dispatched from the push webhook handler when a default-branch push plausibly
drifted project documentation: synthesize a single-file doc patch (LLM-assisted)
and open a docs PR through the pure GitHub Git Database API (no local clones).
"""

import json
import logging
import re
from typing import Any
from urllib.parse import quote

import httpx
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.litellm import byok_request_fields
from app.services.github_auth import get_installation_access_token

logger = logging.getLogger("devorbyx.activities.docs_refresh")

GITHUB_API_BASE = "https://api.github.com"

DOCS_PR_TITLE = "[DevOrbit] Auto-update project documentation"
MAX_DIFF_CHARS_FOR_LLM = 12_000
MAX_DOC_CHARS_FOR_LLM = 20_000

# Added lines matching one of these plausibly change documented API surface.
_SYMBOL_PATTERNS = (
    re.compile(r"^\+\s*(export\s+)?(async\s+)?(function|class|interface|type|enum)\s+\w+"),
    re.compile(r"^\+\s*(export\s+)?(const|let|var)\s+\w+"),
    re.compile(r"^\+\s*(async\s+)?def\s+\w+"),
    re.compile(r"^\+\s*(public|private|protected)?\s*(class|struct|func)\s+\w+"),
    re.compile(r"^\+\s*@\w+\.(get|post|put|patch|delete|route)\b"),
    re.compile(r"^\+\s*(app|router|api)\.(get|post|put|patch|delete|route)\b"),
)


def select_docs_target(affected_files: list[str]) -> str:
    """Picks the single doc file to refresh: first changed docs .md, else README.md."""
    for path in affected_files:
        lowered = path.lower()
        if lowered.startswith("docs/") and lowered.endswith((".md", ".mdx")):
            return path
    return "README.md"


def extract_api_signals(diff_text: str) -> list[str]:
    """Returns added lines that look like new API surface (classes, functions, routes)."""
    signals: list[str] = []
    for line in diff_text.splitlines():
        if not line.startswith("+") or line.startswith("+++"):
            continue
        if any(pattern.search(line) for pattern in _SYMBOL_PATTERNS):
            signals.append(line[1:].strip()[:200])
    return signals[:50]


def _github_headers(token: str) -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "DevOrbit-DocsRefresh/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def _strip_fences(text: str) -> str:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        match = re.match(r"```[a-zA-Z0-9_+\-.]*\n([\s\S]*?)\n?```$", cleaned)
        if match:
            return match.group(1)
    return cleaned


@activity.defn(name="synthesize_docs_patch_activity")
async def synthesize_docs_patch_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Synthesizes a single-file documentation patch for a pushed commit.

    Returns {"status": "no_drift", "reason": ...} when there is nothing worth
    documenting (no API-surface signals, missing target doc, empty LLM patch),
    else {"status": "patch_ready", "target_file": ..., "updated_content": ...,
    "summary": ...}.
    """
    repo_full_name = str(payload["repo_full_name"])
    commit_sha = str(payload["commit_sha"])
    branch = str(payload.get("branch") or "main")
    installation_id = payload.get("installation_id")
    org_id = payload.get("org_id")
    model = str(payload.get("model") or "gpt-4o-mini")
    diff_text = str(payload.get("diff") or "")
    affected_files: list[str] = [str(f) for f in payload.get("affected_files", [])]

    # Deterministic pre-check first: no API-surface signals → no LLM call.
    signals = extract_api_signals(diff_text)
    if not signals:
        logger.info("No API-surface signals in %s; no docs drift", commit_sha[:12])
        return {"status": "no_drift", "reason": "no API-surface signals in diff"}

    target_file = select_docs_target(affected_files)
    token = await get_installation_access_token(installation_id)
    headers = _github_headers(token)

    # Fetch the current target doc content.
    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.get(
                f"{GITHUB_API_BASE}/repos/{repo_full_name}/contents/{quote(target_file)}",
                headers=headers,
                params={"ref": branch},
            )
        except Exception as exc:
            raise ApplicationError(f"Network error fetching {target_file}: {exc}") from exc

    if res.status_code == 404:
        return {"status": "no_drift", "reason": f"target doc {target_file} not found"}
    if res.status_code != 200:
        raise ApplicationError(f"GitHub API returned HTTP {res.status_code} fetching {target_file}")

    try:
        import base64

        current_content = base64.b64decode(res.json()["content"]).decode("utf-8")
        target_sha = res.json()["sha"]
    except Exception as exc:
        raise ApplicationError(f"Invalid GitHub contents response: {exc}") from exc

    if len(current_content) > MAX_DOC_CHARS_FOR_LLM:
        current_content = current_content[:MAX_DOC_CHARS_FOR_LLM]
    trimmed_diff = diff_text[:MAX_DIFF_CHARS_FOR_LLM]

    system_prompt = (
        "You are DevOrbit's documentation refresh engine. You receive one documentation "
        "file and the unified diff of a commit that changed the codebase. Update the "
        "documentation so it stays accurate: new functions, classes, endpoints, or "
        "behavior changes must be reflected; preserve everything still accurate, "
        "including tone, formatting, and structure.\n\n"
        'Respond with STRICT JSON only: {"no_drift": <bool>, "updated_content": '
        '"<the entire updated file, or empty string>", "summary": "<one-line change '
        'summary>"}. Set no_drift=true when the diff needs no doc change (typo fixes, '
        "refactors, internal-only changes). No markdown fences, no explanations."
    )
    user_message = (
        f"**File**: `{target_file}`\n"
        f"**Commit**: `{commit_sha}`\n"
        f"**Detected API-surface signals**:\n```\n"
        + "\n".join(signals)
        + "\n```\n\n**Current file content**:\n```\n"
        + current_content
        + "\n```\n\n**Commit diff** (truncated):\n```diff\n"
        + trimmed_diff
        + "\n```"
    )

    proxy_url = settings.LITELLM_PROXY_URL or "http://localhost:4000"
    base_endpoint = proxy_url.rstrip("/")
    if not base_endpoint.endswith("/chat/completions"):
        base_endpoint = f"{base_endpoint}/chat/completions"

    llm_headers = {"Content-Type": "application/json"}
    auth_token, byok_body, key_source = await byok_request_fields(org_id, model)
    logger.info("LiteLLM docs call key_source=%s model=%s", key_source, model)
    if auth_token:
        llm_headers["Authorization"] = f"Bearer {auth_token}"

    llm_payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0.0,
    }
    llm_payload.update(byok_body)

    async with httpx.AsyncClient(timeout=120.0) as client:
        try:
            llm_res = await client.post(base_endpoint, headers=llm_headers, json=llm_payload)
        except Exception as exc:
            raise ApplicationError(f"LiteLLM proxy connection failure: {exc}") from exc

    if llm_res.status_code != 200:
        raise ApplicationError(
            f"LiteLLM proxy returned HTTP {llm_res.status_code}: {llm_res.text[:200]}"
        )

    try:
        raw_content = llm_res.json()["choices"][0]["message"]["content"]
        parsed = json.loads(_strip_fences(str(raw_content)))
    except Exception as exc:
        raise ApplicationError(f"Invalid LiteLLM response structure: {exc}") from exc

    if parsed.get("no_drift") or not str(parsed.get("updated_content") or "").strip():
        return {"status": "no_drift", "reason": "LLM reported no doc change needed"}
    if parsed["updated_content"] == current_content:
        return {"status": "no_drift", "reason": "LLM produced no changes"}

    return {
        "status": "patch_ready",
        "target_file": target_file,
        "target_sha": target_sha,
        "updated_content": parsed["updated_content"],
        "summary": str(parsed.get("summary") or "")[:500],
    }


@activity.defn(name="commit_docs_patch_activity")
async def commit_docs_patch_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Commits the refreshed doc to `devorbit/docs-{shortsha}` via the GitHub Git DB API.

    Same six-call shape as commit_fix_activity: base head → create branch →
    blob → tree → commit → fast-forward ref.
    """
    repo_full_name = str(payload["repo_full_name"])
    base_branch = str(payload.get("base_branch") or "main")
    target_file = str(payload["target_file"])
    updated_content = str(payload["updated_content"])
    commit_sha = str(payload["commit_sha"])
    installation_id = payload.get("installation_id")

    docs_branch = f"devorbit/docs-{commit_sha[:8]}"
    token = await get_installation_access_token(installation_id)
    headers = _github_headers(token)
    encoded_branch = quote(docs_branch, safe="")
    encoded_base = quote(base_branch, safe="")

    async def call(
        method: str,
        path: str,
        *,
        json_body: dict[str, Any] | None = None,
        ok_statuses: tuple[int, ...] = (200, 201),
    ) -> httpx.Response:
        async with httpx.AsyncClient(timeout=30.0) as client:
            try:
                res = await client.request(
                    method, f"{GITHUB_API_BASE}{path}", headers=headers, json=json_body
                )
            except Exception as exc:
                raise ApplicationError(f"Network error calling GitHub Git API: {exc}") from exc
        if res.status_code not in ok_statuses:
            raise ApplicationError(
                f"GitHub Git API {method} {path} returned HTTP {res.status_code}: {res.text[:200]}"
            )
        return res

    base_res = await call("GET", f"/repos/{repo_full_name}/commits/{encoded_base}")
    base_data = base_res.json()
    base_commit_sha = base_data["sha"]
    base_tree_sha = base_data["commit"]["tree"]["sha"]

    ref_res = await call(
        "POST",
        f"/repos/{repo_full_name}/git/refs",
        json_body={"ref": f"refs/heads/{docs_branch}", "sha": base_commit_sha},
        ok_statuses=(201, 422),
    )
    if ref_res.status_code == 422:
        existing = await call("GET", f"/repos/{repo_full_name}/git/ref/heads/{encoded_branch}")
        base_commit_sha = existing.json()["object"]["sha"]

    blob_res = await call(
        "POST",
        f"/repos/{repo_full_name}/git/blobs",
        json_body={"content": updated_content, "encoding": "utf-8"},
    )
    blob_sha = blob_res.json()["sha"]

    tree_res = await call(
        "POST",
        f"/repos/{repo_full_name}/git/trees",
        json_body={
            "base_tree": base_tree_sha,
            "tree": [{"path": target_file, "mode": "100644", "type": "blob", "sha": blob_sha}],
        },
    )
    tree_sha = tree_res.json()["sha"]

    commit_message = (
        f"docs: auto-update {target_file} for {commit_sha[:8]}\n\n"
        "Automated documentation refresh proposed by the DevOrbit Docs agent (Epic 26)."
    )
    commit_res = await call(
        "POST",
        f"/repos/{repo_full_name}/git/commits",
        json_body={"message": commit_message, "tree": tree_sha, "parents": [base_commit_sha]},
    )
    new_commit_sha = commit_res.json()["sha"]

    await call(
        "PATCH",
        f"/repos/{repo_full_name}/git/refs/heads/{encoded_branch}",
        json_body={"sha": new_commit_sha, "force": False},
    )

    logger.info(
        "Committed docs refresh for %s on branch %s (commit %s)",
        repo_full_name,
        docs_branch,
        new_commit_sha[:8],
    )
    return {"docs_branch": docs_branch, "commit_sha": new_commit_sha}


@activity.defn(name="create_docs_pr_activity")
async def create_docs_pr_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Opens a PR from the docs branch into the base branch. Never touches the base directly."""
    repo_full_name = str(payload["repo_full_name"])
    docs_branch = str(payload["docs_branch"])
    base_branch = str(payload.get("base_branch") or "main")
    target_file = str(payload.get("target_file") or "")
    summary = str(payload.get("summary") or "")
    commit_sha = str(payload.get("commit_sha") or "")
    installation_id = payload.get("installation_id")

    token = await get_installation_access_token(installation_id)
    headers = _github_headers(token)

    body = (
        "## 📚 Automated Documentation Refresh\n\n"
        "DevOrbit detected that this push plausibly drifted project documentation"
        + (f" (`{target_file}`)" if target_file else "")
        + " and refreshed it:\n\n"
        + (f"> {summary}\n\n" if summary else "")
        + (f"**Source commit**: `{commit_sha[:12]}`\n" if commit_sha else "")
        + f"**Base branch**: `{base_branch}`\n\n"
        "_This pull request was generated automatically by the DevOrbit Docs agent. "
        "Please review before merging — never merge blindly._"
    )

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.post(
                f"{GITHUB_API_BASE}/repos/{repo_full_name}/pulls",
                headers=headers,
                json={
                    "title": DOCS_PR_TITLE,
                    "body": body,
                    "head": docs_branch,
                    "base": base_branch,
                },
            )
        except Exception as exc:
            raise ApplicationError(f"Network error creating docs PR: {exc}") from exc

    if res.status_code != 201:
        raise ApplicationError(
            f"GitHub API returned HTTP {res.status_code} creating docs PR: {res.text[:200]}"
        )

    pr_data = res.json()
    logger.info("Opened docs refresh PR %s", pr_data["html_url"])
    return {"pr_url": pr_data["html_url"], "pr_number": pr_data["number"], "status": "pr_created"}
