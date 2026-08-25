"""Temporal Activities for Custom Policy Engine / Rule Scanning (Epic 23, Task 132).

Evaluates repository code changes against organization-defined regex rules with
ReDoS execution timeouts, and persists violations to guardrail_logs.
"""

from __future__ import annotations

import logging
import re
import uuid
from typing import Any

from temporalio import activity

from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid
from app.utils.regex_evaluator import (
    DEFAULT_EVALUATION_TIMEOUT,
    evaluate_regex_with_timeout,
    matches_glob,
)

logger = logging.getLogger("devorbyx.activities.custom_rules")

FETCH_ACTIVE_CUSTOM_RULES_SQL = """
    SELECT id, org_id, name, description, regex_pattern, file_glob, severity, is_active
    FROM custom_rules
    WHERE org_id = $1::uuid AND is_active = true
    ORDER BY created_at ASC
"""

INSERT_GUARDRAIL_LOG_SQL = """
    INSERT INTO guardrail_logs (
        id, org_id, repo_id, custom_rule_id, source,
        pull_request_number, file_path, severity, message, created_at
    ) VALUES (
        $1::uuid, $2::uuid, $3::uuid, $4::uuid, 'custom_rule'::guardrail_log_source,
        $5, $6, $7::guardrail_log_severity, $8, NOW()
    )
"""

HUNK_HEADER_RE = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@")


def _map_rule_severity_to_log_severity(rule_sev: str) -> str:
    """Maps custom rule severity to guardrail_log_severity (info, warning, critical)."""
    s = (rule_sev or "medium").lower()
    if s in ("critical", "high"):
        return "critical"
    elif s in ("medium", "unknown"):
        return "warning"
    return "info"


def parse_diff_files(diff_text: str) -> list[dict[str, Any]]:
    """Parses a unified diff into a list of file changes with line numbers and added content."""
    files: list[dict[str, Any]] = []
    current_file: str | None = None
    current_lines: list[tuple[int, str]] = []  # (line_number, line_content)
    current_line_no = 0

    for line in diff_text.splitlines():
        if line.startswith("diff --git "):
            if current_file and current_lines:
                files.append({"file_path": current_file, "lines": current_lines})
            current_file = None
            current_lines = []
            current_line_no = 0
            continue

        if line.startswith("+++ b/"):
            current_file = line[6:].strip()
            continue
        elif line.startswith("+++ /dev/null"):
            current_file = None
            continue

        m = HUNK_HEADER_RE.match(line)
        if m:
            current_line_no = int(m.group(1))
            continue

        if current_file is None:
            continue

        if line.startswith("+") and not line.startswith("+++"):
            content = line[1:]
            current_lines.append((current_line_no, content))
            current_line_no += 1
        elif line.startswith("-") and not line.startswith("---"):
            # Deletion does not advance target line number
            pass
        else:
            # Context line
            current_line_no += 1

    if current_file and current_lines:
        files.append({"file_path": current_file, "lines": current_lines})

    return files


@activity.defn(name="fetch_active_custom_rules_activity")
async def fetch_active_custom_rules_activity(org_id: str) -> list[dict[str, Any]]:
    """Activity: Fetches all active custom rules for the given organization."""
    try:
        activity.heartbeat(f"Fetching active custom rules for org {org_id}")
    except Exception:
        pass

    org_uuid = normalize_uuid(org_id)
    pool = await get_db_pool()

    async with pool.acquire() as conn:
        rows = await conn.fetch(FETCH_ACTIVE_CUSTOM_RULES_SQL, org_uuid)

    rules = [
        {
            "id": str(r["id"]),
            "org_id": str(r["org_id"]),
            "name": r["name"],
            "description": r["description"],
            "regex_pattern": r["regex_pattern"],
            "file_glob": r["file_glob"],
            "severity": r["severity"],
            "is_active": r["is_active"],
        }
        for r in rows
    ]

    logger.info("Found %d active custom rule(s) for org %s", len(rules), org_id)
    return rules


@activity.defn(name="scan_diff_for_custom_rules_activity")
async def scan_diff_for_custom_rules_activity(
    diff_text: str,
    rules: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Activity: Evaluates diff against active custom rules with ReDoS protection."""
    if not diff_text or not rules:
        return []

    try:
        activity.heartbeat("Scanning diff against custom rules")
    except Exception:
        pass

    parsed_files = parse_diff_files(diff_text)
    findings: list[dict[str, Any]] = []

    for file_info in parsed_files:
        file_path = file_info["file_path"]
        added_lines = file_info["lines"]

        for rule in rules:
            if not rule.get("is_active", True):
                continue

            file_glob = rule.get("file_glob", "*")
            if not matches_glob(file_path, file_glob):
                continue

            pattern = rule.get("regex_pattern", "")
            rule_name = rule.get("name", "Custom Policy")
            rule_id = str(rule.get("id", ""))
            description = rule.get("description", "")
            severity = rule.get("severity", "medium")

            # Check each added line
            for line_no, line_content in added_lines:
                try:
                    matches = evaluate_regex_with_timeout(
                        pattern=pattern,
                        text=line_content,
                        timeout_seconds=DEFAULT_EVALUATION_TIMEOUT,
                    )
                    for m in matches:
                        findings.append(
                            {
                                "custom_rule_id": rule_id,
                                "name": rule_name,
                                "description": description,
                                "severity": severity,
                                "file_path": file_path,
                                "line_number": line_no,
                                "matched_text": m["match"],
                                "message": f"[{rule_name}] {description}",
                            }
                        )
                except TimeoutError:
                    logger.warning(
                        "Custom rule '%s' (id=%s) timed out on %s:%d. Skipping rule for file.",
                        rule_name,
                        rule_id,
                        file_path,
                        line_no,
                    )
                    break  # Skip remaining lines for this rule on this file
                except Exception as exc:
                    logger.warning(
                        "Custom rule '%s' (id=%s) failed with regex error: %s. Skipping.",
                        rule_name,
                        rule_id,
                        exc,
                    )
                    break

    logger.info("Custom rule scan finished with %d finding(s)", len(findings))
    return findings


@activity.defn(name="persist_custom_rule_violations_activity")
async def persist_custom_rule_violations_activity(payload: dict[str, Any]) -> dict[str, Any]:
    """Activity: Inserts detected custom rule violations into the guardrail_logs table."""
    org_id = normalize_uuid(str(payload["org_id"]))
    repo_id = normalize_uuid(str(payload["repo_id"]))
    pull_request_number = payload.get("pull_request_number")
    findings = payload.get("findings", [])

    if not findings:
        return {"persisted": 0}

    pool = await get_db_pool()
    persisted_count = 0

    async with pool.acquire() as conn:
        for f in findings:
            new_id = uuid.uuid4()
            rule_uuid = (
                normalize_uuid(str(f["custom_rule_id"])) if f.get("custom_rule_id") else None
            )
            log_severity = _map_rule_severity_to_log_severity(f.get("severity", "medium"))
            file_path = str(f["file_path"])
            message = str(f.get("message", f"Custom policy violation in {file_path}"))

            await conn.execute(
                INSERT_GUARDRAIL_LOG_SQL,
                new_id,
                org_id,
                repo_id,
                rule_uuid,
                pull_request_number,
                file_path,
                log_severity,
                message,
            )
            persisted_count += 1

    logger.info("Persisted %d custom rule violation(s) to guardrail_logs", persisted_count)
    return {"persisted": persisted_count}
