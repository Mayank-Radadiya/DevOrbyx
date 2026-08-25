"""Task 114: Auto-remediation activities.

Implements the backend half of Epic 17: fetching the violating file, generating a
fix via LLM (structured JSON output), committing it through the pure GitHub Git
Database API (no local clones), and opening a fix Pull Request.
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
from app.core.database import get_db_pool
from app.core.litellm import byok_request_fields
from app.ingestion.embedder import normalize_uuid
from app.services.github_auth import get_installation_access_token

logger = logging.getLogger("devorbyx.activities.github_git")

# ponytail: ~4 chars/token heuristic; swap for tiktoken if precision ever matters.
CHARS_PER_TOKEN = 4
MAX_FIX_FILE_TOKENS = 30_000

GITHUB_API_BASE = "https://api.github.com"

VIOLATION_CONTEXT_QUERY = """
SELECT rt.id AS task_id,
       rt.org_id,
       rt.repo_id,
       gl.id AS guardrail_log_id,
       gl.file_path,
       gl.message AS violation_message,
       gl.severity,
       r.full_name,
       r.default_branch,
       o.github_installation_id,
       g.name AS rule_name
FROM remediation_tasks rt
JOIN guardrail_logs gl ON gl.id = rt.guardrail_log_id
JOIN repos r ON r.id = rt.repo_id
JOIN orgs o ON o.id = r.org_id
LEFT JOIN guardrails g ON g.id = gl.guardrail_id
WHERE rt.id = $1::uuid
"""


def _github_headers(token: str) -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "DevOrbit-AutoFix/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def strip_code_fences(text: str) -> str:
    """Strips markdown code fences and conversational wrappers from LLM output.

    LLMs frequently wrap file content in ```lang ... ``` fences or prepend prose
    like "Here is the fixed code:". Committing either verbatim corrupts the user's
    build, so this is applied defensively before any blob upload.

    Fence-free input is returned byte-for-byte untouched.
    """
    if not text:
        return text

    cleaned = text.strip()

    # Whole-output fence: ```lang\n...\n```
    if cleaned.startswith("```"):
        match = re.match(r"```[a-zA-Z0-9_+\-.]*\n([\s\S]*?)\n?```$", cleaned)
        if match:
            return match.group(1).rstrip("\n")
        return cleaned

    # Embedded fence with short surrounding prose ("Here is the fixed code:\n```...").
    # Never unwraps fences that appear mid-file alongside substantial other content.
    fenced = re.search(r"```[a-zA-Z0-9_+\-.]*\n([\s\S]*?)\n```", cleaned)
    if fenced:
        prose = (cleaned[: fenced.start()] + cleaned[fenced.end() :]).strip()
        if len(prose) < 200:
            return fenced.group(1).rstrip("\n")

    return text


def _extract_fixed_code(raw_content: str) -> str:
    """Extracts the corrected file content from an LLM chat completion body.

    Tries strict JSON ({\"fixed_code\": \"...\"}), then the same after unwrapping
    a prose/fenced envelope, then treats the output as raw (possibly fenced) code.
    """
    stripped = strip_code_fences(raw_content)
    candidates = [raw_content.strip(), stripped]
    for candidate in candidates:
        try:
            parsed = json.loads(candidate)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict) and isinstance(parsed.get("fixed_code"), str):
            return strip_code_fences(parsed["fixed_code"])

    # Model ignored response_format entirely.
    return stripped


@activity.defn(name="fetch_violation_context_activity")
async def fetch_violation_context_activity(task_id: str) -> dict[str, Any]:
    """Fetches the original violation plus the raw content of the violating file.

    Marks the remediation task 'generating' on success. Raises a non-retryable
    ApplicationError when the file exceeds the auto-fix token budget so the
    workflow can fail fast instead of hanging on an oversized LLM request.
    """
    logger.info("Fetching remediation context for task %s", task_id)

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(VIOLATION_CONTEXT_QUERY, normalize_uuid(task_id))

    if row is None:
        raise ApplicationError(
            f"Remediation task {task_id} not found",
            type="not_found",
            non_retryable=True,
        )

    file_path = row["file_path"]
    repo_full_name = row["full_name"]
    base_branch = row["default_branch"] or "main"
    installation_id = row["github_installation_id"]

    token = await get_installation_access_token(installation_id)
    url = f"{GITHUB_API_BASE}/repos/{repo_full_name}/contents/{quote(file_path, safe='/')}"
    params: dict[str, Any] = {"ref": base_branch}

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.get(url, headers=_github_headers(token), params=params)
        except Exception as exc:
            logger.error(
                "Network failure downloading %s from %s: %s",
                file_path,
                repo_full_name,
                exc,
            )
            raise ApplicationError(f"Network error fetching file content: {exc}") from exc

    if res.status_code == 404:
        raise ApplicationError(
            f"File {file_path} not found on branch {base_branch} of {repo_full_name}",
            type="file_not_found",
            non_retryable=True,
        )
    if res.status_code != 200:
        raise ApplicationError(
            f"GitHub API returned HTTP {res.status_code} fetching {file_path}: {res.text[:200]}"
        )

    file_content = res.text

    estimated_tokens = len(file_content) // CHARS_PER_TOKEN
    if estimated_tokens > MAX_FIX_FILE_TOKENS:
        raise ApplicationError(
            "File too large for auto-remediation",
            type="file_too_large",
            non_retryable=True,
        )

    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE remediation_tasks
            SET status = 'generating', updated_at = now()
            WHERE id = $1::uuid
            """,
            normalize_uuid(task_id),
        )

    return {
        "task_id": str(row["task_id"]),
        "guardrail_log_id": str(row["guardrail_log_id"]),
        "org_id": str(row["org_id"]),
        "repo_id": str(row["repo_id"]),
        "file_path": file_path,
        "violation_message": row["violation_message"],
        "rule_name": row["rule_name"],
        "severity": row["severity"],
        "repo_full_name": repo_full_name,
        "base_branch": base_branch,
        "installation_id": int(installation_id) if installation_id else None,
        "file_content": file_content,
    }


@activity.defn(name="generate_fix_activity")
async def generate_fix_activity(
    file_path: str,
    original_content: str,
    violation_message: str,
    rule_name: str = "",
    model: str = "gpt-4o",
    org_id: str | None = None,
) -> dict[str, Any]:
    """Prompts the LLM to regenerate the full corrected file via structured output."""
    logger.info("Generating auto-fix for %s (%d chars)", file_path, len(original_content))

    system_prompt = (
        "You are DevOrbit's auto-remediation engine. You receive one source file and "
        "one rule violation. Rewrite ONLY the parts needed to resolve the violation, "
        "preserving all unrelated code, imports, formatting, and behavior.\n\n"
        'Respond with STRICT JSON only: {"fixed_code": "<the entire corrected file>"}. '
        "No markdown fences, no explanations, no conversational text."
    )
    user_message = f"""**File**: `{file_path}`
**Violated rule**: {rule_name or "(unspecified)"}
**Violation**: {violation_message}

**Current file content**:
```
{original_content}
```

Return the full corrected file as JSON {{"fixed_code": "..."}}."""

    proxy_url = settings.LITELLM_PROXY_URL or "http://localhost:4000"
    base_endpoint = proxy_url.rstrip("/")
    if not base_endpoint.endswith("/chat/completions"):
        base_endpoint = f"{base_endpoint}/chat/completions"

    headers = {"Content-Type": "application/json"}
    auth_token, byok_body, key_source = await byok_request_fields(org_id, model)
    logger.info("LiteLLM call key_source=%s model=%s", key_source, model)
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"

    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0.0,
    }
    payload.update(byok_body)

    async with httpx.AsyncClient(timeout=120.0) as client:
        try:
            res = await client.post(base_endpoint, headers=headers, json=payload)
        except Exception as exc:
            logger.error("LiteLLM proxy connection failure at %s: %s", base_endpoint, exc)
            raise ApplicationError(f"LiteLLM proxy connection failure: {exc}") from exc

    if res.status_code != 200:
        raise ApplicationError(f"LiteLLM proxy returned HTTP {res.status_code}: {res.text[:200]}")

    try:
        raw_content = res.json()["choices"][0]["message"]["content"]
    except Exception as exc:
        raise ApplicationError(f"Invalid LiteLLM response structure: {exc}") from exc

    fixed_code = _extract_fixed_code(str(raw_content))
    if not fixed_code.strip():
        raise ApplicationError(
            "LLM returned empty fixed code",
            type="empty_fix",
            non_retryable=True,
        )
    if fixed_code == original_content:
        raise ApplicationError(
            "LLM produced no changes to the file",
            type="noop_fix",
            non_retryable=True,
        )

    return {"fixed_code": fixed_code}


@activity.defn(name="commit_fix_activity")
async def commit_fix_activity(
    repo_full_name: str,
    base_branch: str,
    file_path: str,
    fixed_code: str,
    guardrail_log_id: str,
    violation_message: str = "",
    installation_id: int | None = None,
) -> dict[str, Any]:
    """Commits the fix to a new branch purely through the GitHub Git Database API.

    Exactly six sequential REST calls, no local clone:
      1. GET  /commits/{base_branch}   -> base commit sha + base tree sha
      2. POST /git/refs                -> create devorbit/fix-{guardrail_log_id}
      3. POST /git/blobs               -> upload fixed file content
      4. POST /git/trees               -> new tree = base tree + replaced blob
      5. POST /git/commits             -> commit pointing at the new tree
      6. PATCH /git/refs/heads/{branch}-> fast-forward branch to the new commit
    """
    fix_branch = f"devorbit/fix-{guardrail_log_id}"
    token = await get_installation_access_token(installation_id)
    headers = _github_headers(token)
    encoded_branch = quote(fix_branch, safe="")
    encoded_base = quote(base_branch, safe="")

    call_log: list[str] = []

    async def call(
        method: str,
        path: str,
        *,
        json_body: dict[str, Any] | None = None,
        ok_statuses: tuple[int, ...] = (200, 201),
    ) -> httpx.Response:
        call_log.append(f"{method} {path}")
        async with httpx.AsyncClient(timeout=30.0) as client:
            try:
                res = await client.request(
                    method, f"{GITHUB_API_BASE}{path}", headers=headers, json=json_body
                )
            except Exception as exc:
                logger.error("Network failure calling %s %s: %s", method, path, exc)
                raise ApplicationError(f"Network error calling GitHub Git API: {exc}") from exc
        if res.status_code not in ok_statuses:
            raise ApplicationError(
                f"GitHub Git API {method} {path} returned HTTP {res.status_code}: {res.text[:200]}"
            )
        return res

    # 1. Base branch head: commit SHA + its tree SHA in a single call.
    base_res = await call("GET", f"/repos/{repo_full_name}/commits/{encoded_base}")
    base_data = base_res.json()
    base_commit_sha = base_data["sha"]
    base_tree_sha = base_data["commit"]["tree"]["sha"]

    # 2. Create the fix branch off the base head (422 => branch already exists on retry).
    ref_res = await call(
        "POST",
        f"/repos/{repo_full_name}/git/refs",
        json_body={"ref": f"refs/heads/{fix_branch}", "sha": base_commit_sha},
        ok_statuses=(201, 422),
    )
    if ref_res.status_code == 422:
        existing = await call("GET", f"/repos/{repo_full_name}/git/ref/heads/{encoded_branch}")
        base_commit_sha = existing.json()["object"]["sha"]

    # 3. Upload the corrected file as a blob.
    blob_res = await call(
        "POST",
        f"/repos/{repo_full_name}/git/blobs",
        json_body={"content": fixed_code, "encoding": "utf-8"},
    )
    blob_sha = blob_res.json()["sha"]

    # 4. New tree based on the base tree, replacing exactly one entry.
    tree_res = await call(
        "POST",
        f"/repos/{repo_full_name}/git/trees",
        json_body={
            "base_tree": base_tree_sha,
            "tree": [{"path": file_path, "mode": "100644", "type": "blob", "sha": blob_sha}],
        },
    )
    tree_sha = tree_res.json()["sha"]

    short_violation = ((violation_message or "").split("\n"))[0][:200]
    commit_message = (
        f"fix(guardrails): auto-remediate violation in {file_path}\n\n"
        f"{short_violation}\n\n"
        "Automated fix proposed by the DevOrbit AutoFix agent (Epic 17)."
    )

    # 5. Commit the new tree with the base commit as parent.
    commit_res = await call(
        "POST",
        f"/repos/{repo_full_name}/git/commits",
        json_body={"message": commit_message, "tree": tree_sha, "parents": [base_commit_sha]},
    )
    new_commit_sha = commit_res.json()["sha"]

    # 6. Fast-forward the fix branch ref to the new commit.
    await call(
        "PATCH",
        f"/repos/{repo_full_name}/git/refs/heads/{encoded_branch}",
        json_body={"sha": new_commit_sha, "force": False},
    )

    logger.info(
        "Committed auto-fix for %s on branch %s (commit %s, calls=%s)",
        repo_full_name,
        fix_branch,
        new_commit_sha[:8],
        len(call_log),
    )

    return {
        "fix_branch": fix_branch,
        "commit_sha": new_commit_sha,
        "blob_sha": blob_sha,
        "tree_sha": tree_sha,
    }


@activity.defn(name="create_fix_pr_activity")
async def create_fix_pr_activity(
    task_id: str,
    repo_full_name: str,
    fix_branch: str,
    base_branch: str,
    file_path: str,
    violation_message: str = "",
    installation_id: int | None = None,
) -> dict[str, Any]:
    """Opens a PR from the fix branch into the base branch and marks the task committed."""
    token = await get_installation_access_token(installation_id)
    headers = _github_headers(token)

    title = f"Auto-fix: guardrail violation in {file_path}"
    first_line = ((violation_message or "").split("\n"))[0][:500] or "Guardrail violation"
    body = (
        f"## 🤖 Automated Remediation\n\n"
        f"DevOrbit's AutoFix agent resolved a **critical** guardrail violation:\n\n"
        f"> {first_line}\n\n"
        f"**File**: `{file_path}`\n"
        f"**Base branch**: `{base_branch}`\n\n"
        "_This pull request was generated automatically by the DevOrbit AutoFix agent. "
        "Please review before merging._"
    )

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            res = await client.post(
                f"{GITHUB_API_BASE}/repos/{repo_full_name}/pulls",
                headers=headers,
                json={"title": title, "body": body, "head": fix_branch, "base": base_branch},
            )
        except Exception as exc:
            raise ApplicationError(f"Network error creating fix PR: {exc}") from exc

    if res.status_code != 201:
        raise ApplicationError(
            f"GitHub API returned HTTP {res.status_code} creating fix PR: {res.text[:200]}"
        )

    pr_data = res.json()

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE remediation_tasks
            SET status = 'committed', pr_url = $2, pr_number = $3,
                error_message = NULL, updated_at = now()
            WHERE id = $1::uuid
            """,
            normalize_uuid(task_id),
            pr_data["html_url"],
            pr_data["number"],
        )

    logger.info("Opened auto-fix PR %s for task %s", pr_data["html_url"], task_id)
    return {"pr_url": pr_data["html_url"], "pr_number": pr_data["number"], "status": "committed"}


@activity.defn(name="mark_remediation_failed_activity")
async def mark_remediation_failed_activity(task_id: str, error_message: str) -> dict[str, Any]:
    """Records a terminal failure so tasks never hang in 'generating' forever."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE remediation_tasks
            SET status = 'failed', error_message = $2, updated_at = now()
            WHERE id = $1::uuid
            """,
            normalize_uuid(task_id),
            (error_message or "Unknown error")[:2000],
        )
    return {"status": "failed"}
