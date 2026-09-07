"""Task 181 — Pre-flight reviewer agent activity.

Performs a lightweight LLM-based review after the testing guardrail and
before PR creation. Checks the final diff against:
1. style_guide_paths defined in .devorbit.yml (retrieved from the repo).
2. Project Brain standing rules / guardrails from the database.
3. Codebase conventions from Project Brain RAG.

Reports issues as structured suggestions without blocking the workflow.
"""

from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field
from temporalio import activity

from app.activities.run_execution import workspace_dir_for
from app.core.database import get_db_pool
from app.core.events import emit_event
from app.core.litellm import call_litellm_json, resolve_run_model
from app.ingestion.embedder import normalize_uuid
from app.services.config_sync import resolve_effective_config
from app.services.context_assembler import (
    fetch_active_guardrails,
    retrieve_codebase_context,
)
from app.services.sandbox.base import SandboxHandle
from app.services.sandbox.docker_provider import DockerSandboxProvider

logger = logging.getLogger("devorbyx.activities.review")

EMPTY_TREE_SHA = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"


class ReviewFinding(BaseModel):
    file: str = Field(default="", description="Path of the file relative to repository root")
    line: int | None = Field(default=None, description="Line number of the issue if applicable")
    suggestion: str = Field(default="", description="Actionable suggestion or issue description")
    category: str = Field(
        default="convention",
        description="Category: convention, style, or potential_issue",
    )

    # Parity aliases for Task 182 / schema / UI
    file_path: str | None = None
    line_number: int | None = None
    message: str | None = None

    def model_post_init(self, __context: Any) -> None:
        if not self.file_path and self.file:
            self.file_path = self.file
        elif not self.file and self.file_path:
            self.file = self.file_path

        if self.line_number is None and self.line is not None:
            self.line_number = self.line
        elif self.line is None and self.line_number is not None:
            self.line = self.line_number

        if not self.message and self.suggestion:
            self.message = self.suggestion
        elif not self.suggestion and self.message:
            self.suggestion = self.message

    def to_dict(self) -> dict[str, Any]:
        file_val = self.file or self.file_path or ""
        line_val = self.line if self.line is not None else self.line_number
        suggestion_val = self.suggestion or self.message or ""
        cat_val = self.category or "convention"
        return {
            "file": file_val,
            "line": line_val,
            "suggestion": suggestion_val,
            "category": cat_val,
            "file_path": file_val,
            "line_number": line_val,
            "message": suggestion_val,
        }


class PreflightReviewResponse(BaseModel):
    findings: list[ReviewFinding] = Field(default_factory=list)


async def extract_style_guides(
    style_guide_paths: list[str],
    workspace_path: str | Path | None = None,
    sandbox_id: str | None = None,
) -> list[dict[str, str]]:
    """Retrieves the contents of style guide files directly from the cloned repository.

    Logs a warning and skips missing files gracefully to avoid file-not-found crashes.
    """
    guides: list[dict[str, str]] = []
    if not style_guide_paths:
        return guides

    ws = Path(workspace_path).resolve() if workspace_path else None

    for raw_path in style_guide_paths:
        clean_path = str(raw_path or "").strip()
        if not clean_path:
            continue

        content: str | None = None

        # 1. Attempt host filesystem read
        if ws and ws.exists() and ws.is_dir():
            target_file = (ws / clean_path).resolve()
            try:
                if target_file.is_file() and str(target_file).startswith(str(ws)):
                    content = target_file.read_text(encoding="utf-8", errors="replace")
            except Exception as exc:
                logger.warning("Error reading local style guide %s: %s", clean_path, exc)

        # 2. Attempt sandbox container read if host file not found
        if content is None and sandbox_id:
            try:
                provider = DockerSandboxProvider()
                handle = SandboxHandle(provider="docker", name=sandbox_id, run_id="", user_id="")
                content = await provider.read_file(handle, f"/workspace/{clean_path}")
            except Exception as exc:
                logger.debug("Could not read style guide %s from sandbox: %s", clean_path, exc)

        if content:
            guides.append({"path": clean_path, "content": content[:50000]})
        else:
            logger.warning(
                "Style guide file '%s' specified in .devorbit.yml was not found; skipping.",
                clean_path,
            )

    return guides


async def get_review_diff(
    run_id: str,
    sandbox_id: str | None = None,
    workspace_path: str | None = None,
) -> str:
    """Collects the unified git diff generated by the coder agent."""
    diff_script = f"""
cd /workspace 2>/dev/null || exit 9
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git init -q && git config user.email agent@devorbyx.dev && git config user.name devorbyx-agent
fi
git add -A >/dev/null 2>&1
BASE=$(git rev-parse --verify HEAD 2>/dev/null) || BASE={EMPTY_TREE_SHA}
git diff --cached --no-renames "$BASE" 2>/dev/null
"""
    if sandbox_id:
        try:
            provider = DockerSandboxProvider()
            handle = SandboxHandle(provider="docker", name=sandbox_id, run_id=run_id, user_id="")
            res = await provider.exec(handle, diff_script, timeout_s=30)
            if res.exit_code == 0 and res.stdout:
                return res.stdout
        except Exception as exc:
            logger.warning("Failed to collect diff from sandbox %s: %s", sandbox_id, exc)

    # Fallback to host workspace if available
    ws = workspace_path or workspace_dir_for(run_id)
    if ws and Path(ws).exists() and (Path(ws) / ".git").exists():
        try:
            proc = await asyncio.create_subprocess_exec(
                "git",
                "diff",
                "HEAD",
                cwd=ws,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, _ = await proc.communicate()
            if proc.returncode == 0 and stdout:
                return stdout.decode(errors="replace")
        except Exception as exc:
            logger.warning("Failed to collect diff from host workspace %s: %s", ws, exc)

    return ""


def assemble_review_prompt(
    style_guides: list[dict[str, str]],
    standing_rules: list[dict[str, Any]],
    conventions: list[dict[str, Any]] | list[str] | None,
    diff_text: str,
) -> tuple[str, str]:
    """Assembles system and user prompts with style guides, standing rules, and diff."""
    # Style Guides
    if style_guides:
        guide_blocks = []
        for g in style_guides:
            path = g.get("path", "unknown")
            text = (g.get("content") or "").strip()
            guide_blocks.append(f"### Style Guide: {path}\n{text}")
        style_guide_section = "\n\n".join(guide_blocks)
    else:
        style_guide_section = "No external style guides configured in .devorbit.yml."

    # Standing Rules / Guardrails
    if standing_rules:
        rule_lines = []
        for r in standing_rules:
            sev = str(r.get("severity") or "warning").upper()
            name = r.get("name") or "Standing Rule"
            desc = r.get("description") or ""
            rule_lines.append(f"- [{sev}] {name}: {desc}")
        standing_rules_section = "\n".join(rule_lines)
    else:
        standing_rules_section = "No custom standing rules or guardrails configured."

    # Codebase Conventions (RAG)
    if conventions:
        conv_blocks = []
        for idx, c in enumerate(conventions, start=1):
            if isinstance(c, dict):
                fp = c.get("file_path", "unknown")
                txt = (c.get("chunk_text") or c.get("content") or "").strip()
                conv_blocks.append(f"--- [Convention Chunk #{idx}: {fp}] ---\n{txt[:1500]}")
            elif isinstance(c, str):
                conv_blocks.append(f"--- [Convention Chunk #{idx}] ---\n{c.strip()[:1500]}")
        conventions_section = "\n\n".join(conv_blocks)
    else:
        conventions_section = "No additional codebase conventions retrieved from Project Brain."

    system_prompt = f"""You are DevOrbit Pre-Flight Code Reviewer, an expert AI reviewer.
Your role is to evaluate the final code diff generated before opening a Pull Request.
You perform a lightweight review to check the generated diff against style guides
defined in .devorbit.yml, standing rules, and Project Brain conventions.

CRITICAL REVIEW RULES:
1. These findings are non-blocking suggestions, NOT hard gates. Focus on actionable feedback.
2. Check for adherence to style guides, coding standards, naming conventions, and standing rules.
3. Categorize each finding into one of:
   - "convention": Architectural patterns, codebase conventions, or standing rule violations.
   - "style": Style guide rules, formatting, naming conventions, import ordering.
   - "potential_issue": Subtle bugs, unhandled null/undefined values, or anti-patterns in diff.
4. For each finding, output:
   - "file": The relative path of the file where the deviation occurs.
   - "line": Line number in the modified code if identifiable from diff hunk (int), or null.
   - "suggestion": Clear, constructive explanation of the deviation and how to address it.
   - "category": One of "convention", "style", "potential_issue".

=== STYLE GUIDES (from .devorbit.yml) ===
{style_guide_section}

=== STANDING RULES & GUARDRAILS (Project Brain) ===
{standing_rules_section}

=== CODEBASE CONVENTIONS (Project Brain RAG) ===
{conventions_section}

Output your findings strictly in JSON format matching the schema:
{{
  "findings": [
    {{
      "file": "src/app.ts",
      "line": 42,
      "suggestion": "Use internal logger instead of console.log per standing rules",
      "category": "convention"
    }}
  ]
}}
If no issues or deviations are found, return {{"findings": []}}.
"""

    user_prompt = f"""Please review the following git diff against style guides & standing rules:

```diff
{diff_text}
```
"""
    return system_prompt, user_prompt


@activity.defn(name="preflight_review_activity")
async def preflight_review_activity(
    run_id: str, repo_id: str, org_id: str | None = None
) -> dict[str, Any]:
    """Execute pre-flight code review against style guides, standing rules, and conventions.

    Runs after the deterministic testing guardrail and before PR creation.
    Crucial: Non-blocking — catches all exceptions gracefully and returns suggestions.
    """
    logger.info("Executing preflight_review_activity for run_id=%s, repo_id=%s", run_id, repo_id)
    try:
        pool = await get_db_pool()
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT r.sandbox_id, repos.org_id
                FROM runs r
                JOIN repos ON repos.id = r.repo_id
                WHERE r.id = $1::uuid
                """,
                normalize_uuid(run_id),
            )
        if not row:
            logger.warning("Run %s not found in DB; skipping preflight review.", run_id)
            return {"findings": [], "status": "skipped", "reason": "run_not_found"}

        effective_org_id = str(org_id or row["org_id"])
        sandbox_id = row["sandbox_id"]
        workspace_path = workspace_dir_for(run_id)

        # 1. Extract style guides from .devorbit.yml
        eff_config = await resolve_effective_config(
            repo_id=repo_id, repo_path=workspace_path, pool=pool
        )
        style_guide_paths = eff_config.get("style_guide_paths") or []
        style_guides = await extract_style_guides(
            style_guide_paths=style_guide_paths,
            workspace_path=workspace_path,
            sandbox_id=sandbox_id,
        )

        # 2. Query Project Brain: active standing rules / guardrails
        standing_rules = await fetch_active_guardrails(
            org_id=effective_org_id, repo_id=repo_id, pool=pool
        )
        try:
            async with pool.acquire() as conn:
                c_rows = await conn.fetch(
                    """
                    SELECT name, description, severity
                    FROM custom_rules
                    WHERE org_id = $1::uuid AND is_active = true
                    ORDER BY created_at ASC
                    """,
                    normalize_uuid(effective_org_id),
                )
                for cr in c_rows:
                    standing_rules.append(
                        {
                            "name": cr["name"],
                            "description": cr["description"] or "",
                            "severity": cr["severity"] or "warning",
                        }
                    )
        except Exception as cr_exc:
            logger.debug("Could not query custom_rules for preflight review: %s", cr_exc)

        # 3. Query Project Brain: RAG codebase conventions
        conventions: list[dict[str, Any]] = []
        try:
            conventions = await retrieve_codebase_context(
                repo_id=repo_id,
                query="code conventions, style guides, and architectural standards",
                limit=5,
                pool=pool,
                org_id=effective_org_id,
            )
        except Exception as rag_exc:
            logger.warning("RAG retrieval failed for preflight review: %s", rag_exc)

        # 4. Collect git diff
        diff_text = await get_review_diff(
            run_id=run_id, sandbox_id=sandbox_id, workspace_path=workspace_path
        )
        if not diff_text.strip():
            logger.info("No git diff detected for run %s; preflight review empty.", run_id)
            return {"findings": [], "status": "completed", "reason": "no_diff"}

        # 5. Assemble Prompt
        system_prompt, user_prompt = assemble_review_prompt(
            style_guides=style_guides,
            standing_rules=standing_rules,
            conventions=conventions,
            diff_text=diff_text,
        )

        # 6. Route LLM call through LiteLLM proxy
        resolved_model = await resolve_run_model(
            org_id=effective_org_id,
            repo_id=repo_id,
            workspace_path=workspace_path,
        )

        fallback = PreflightReviewResponse(findings=[])
        response, meta = await call_litellm_json(
            prompt=user_prompt,
            schema=PreflightReviewResponse,
            fallback=fallback,
            system=system_prompt,
            org_id=effective_org_id,
            repo_id=repo_id,
            run_id=run_id,
            temperature=0.1,
            model=resolved_model,
        )

        serialized_findings = [f.to_dict() for f in response.findings]
        logger.info(
            "Preflight review generated %d findings for run %s (model: %s)",
            len(serialized_findings),
            run_id,
            meta.get("model", resolved_model),
        )

        # 7. Persist to DB (best-effort)
        try:
            async with pool.acquire() as conn:
                await conn.execute(
                    "UPDATE runs SET preflight_review = $2::jsonb, updated_at = now() "
                    "WHERE id = $1::uuid",
                    normalize_uuid(run_id),
                    json.dumps(serialized_findings),
                )
                await emit_event(
                    conn,
                    event_type="preflight_review_completed",
                    summary_text=(
                        f"Pre-flight review generated {len(serialized_findings)} suggestion(s)."
                    ),
                    run_id=run_id,
                )
        except Exception as db_exc:
            logger.warning(
                "Could not persist preflight review to DB for run %s: %s", run_id, db_exc
            )

        return {"findings": serialized_findings, "status": "completed"}

    except Exception as exc:
        # Graceful degradation: never fail the workflow
        logger.warning(
            "Preflight review encountered error for run %s: %s; proceeding gracefully.",
            run_id,
            exc,
        )
        return {"findings": [], "status": "error", "reason": str(exc)}
