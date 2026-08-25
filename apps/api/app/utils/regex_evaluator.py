"""Deterministic regex policy engine with ReDoS timeout protection (Epic 23, Task 132).

Provides safe regex evaluation with execution timeouts to protect worker nodes
against catastrophic backtracking (Regular Expression Denial of Service).
"""

from __future__ import annotations

import fnmatch
import logging
import multiprocessing
import os
import re
from typing import Any

logger = logging.getLogger("devorbyx.security.regex_evaluator")

DEFAULT_EVALUATION_TIMEOUT = 1.0  # seconds


def matches_glob(file_path: str, file_glob: str) -> bool:
    """Evaluates whether a relative file path matches a glob pattern.

    Supports:
    - Wildcard all: '*'
    - Extension globs: '*.py', '*.ts', '*.js'
    - Nested directory globs: 'src/**/*.js', 'app/**', 'tests/*'
    - Exact filenames: 'package.json', 'Dockerfile'
    """
    if not file_glob or file_glob.strip() == "*":
        return True

    norm_path = file_path.strip().replace("\\", "/").lstrip("/")
    norm_glob = file_glob.strip().replace("\\", "/").lstrip("/")
    base_name = os.path.basename(norm_path)

    # 1. If glob has no directory separators, check against basename as well as full path
    if "/" not in norm_glob:
        if fnmatch.fnmatch(base_name, norm_glob) or fnmatch.fnmatch(norm_path, norm_glob):
            return True
        return False

    # 2. Match full path using fnmatch
    if fnmatch.fnmatch(norm_path, norm_glob):
        return True

    # 3. Handle ** wildcard prefixes and infixes
    if norm_glob.startswith("**/"):
        suffix_glob = norm_glob[3:]
        if fnmatch.fnmatch(norm_path, suffix_glob) or fnmatch.fnmatch(base_name, suffix_glob):
            return True
        # Also match subdirectories
        parts = norm_path.split("/")
        for i in range(len(parts)):
            subpath = "/".join(parts[i:])
            if fnmatch.fnmatch(subpath, suffix_glob):
                return True

    return False


def _regex_worker(pattern_str: str, text: str, queue: multiprocessing.Queue) -> None:
    """Worker process target that compiles and searches the regex."""
    try:
        compiled = re.compile(pattern_str, re.MULTILINE)
        matches: list[dict[str, Any]] = []

        for m in compiled.finditer(text):
            start = m.start()
            end = m.end()
            line_no = text.count("\n", 0, start) + 1
            col_no = start - text.rfind("\n", 0, start)
            matches.append(
                {
                    "match": m.group(0),
                    "start": start,
                    "end": end,
                    "line": line_no,
                    "column": col_no,
                }
            )

        queue.put(("success", matches))
    except Exception as exc:
        queue.put(("error", str(exc)))


def evaluate_regex_with_timeout(
    pattern: str,
    text: str,
    timeout_seconds: float = DEFAULT_EVALUATION_TIMEOUT,
) -> list[dict[str, Any]]:
    """Evaluates a regular expression against text with a strict timeout.

    Uses an isolated multiprocessing process so that catastrophic backtracking (ReDoS)
    can be forcefully terminated without hanging worker threads or locking the GIL.

    Raises:
        TimeoutError: If execution exceeds timeout_seconds.
        re.error: If regex pattern syntax is invalid.
    """
    # Pre-validate regex syntax in current process to fail fast on invalid syntax
    try:
        re.compile(pattern, re.MULTILINE)
    except re.error as err:
        raise err

    # Short circuit for empty text
    if not text:
        return []

    # Use multiprocessing with a Queue to run in an isolated process
    ctx = multiprocessing.get_context("spawn")
    queue = ctx.Queue()
    proc = ctx.Process(target=_regex_worker, args=(pattern, text, queue))
    proc.start()

    proc.join(timeout=timeout_seconds)

    if proc.is_alive():
        # Process is still running -> catastrophic backtracking / ReDoS detected
        proc.terminate()
        proc.join(timeout=0.2)
        if proc.is_alive():
            try:
                proc.kill()
            except Exception:
                pass
        raise TimeoutError(
            f"Regex evaluation timed out after {timeout_seconds}s "
            "(catastrophic backtracking / ReDoS)"
        )

    if not queue.empty():
        status, payload = queue.get_nowait()
        if status == "success":
            return payload
        else:
            raise re.error(payload)

    return []


def evaluate_file_against_custom_rules(
    file_path: str,
    content: str,
    rules: list[dict[str, Any]],
    timeout_seconds: float = DEFAULT_EVALUATION_TIMEOUT,
) -> list[dict[str, Any]]:
    """Evaluates a single file against a list of active custom rules.

    Returns a list of violation findings:
    [
        {
            "custom_rule_id": str,
            "name": str,
            "description": str,
            "severity": str,
            "file_path": str,
            "line_number": int,
            "message": str,
            "matched_text": str,
        }
    ]
    """
    findings: list[dict[str, Any]] = []

    for rule in rules:
        if not rule.get("is_active", True):
            continue

        file_glob = rule.get("file_glob", "*")
        if not matches_glob(file_path, file_glob):
            continue

        pattern = rule.get("regex_pattern", "")
        rule_name = rule.get("name", "Custom Security Policy")
        rule_id = str(rule.get("id", ""))
        severity = rule.get("severity", "medium")
        description = rule.get("description", f"Violation of custom rule '{rule_name}'")

        try:
            matches = evaluate_regex_with_timeout(
                pattern=pattern,
                text=content,
                timeout_seconds=timeout_seconds,
            )

            for m in matches:
                findings.append(
                    {
                        "custom_rule_id": rule_id,
                        "name": rule_name,
                        "description": description,
                        "severity": severity,
                        "file_path": file_path,
                        "line_number": m["line"],
                        "message": f"Rule '{rule_name}' violation: {description}",
                        "matched_text": m["match"],
                    }
                )

        except TimeoutError:
            logger.warning(
                "Custom rule '%s' (id=%s) timed out on %s (possible ReDoS). Skipping rule.",
                rule_name,
                rule_id,
                file_path,
            )
        except re.error as err:
            logger.warning(
                "Custom rule '%s' (id=%s) has invalid regex pattern '%s': %s. Skipping.",
                rule_name,
                rule_id,
                pattern,
                err,
            )

    return findings
