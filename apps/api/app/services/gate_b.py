"""Gate B (Tasks 87-88): deterministic post-execution diff checker.

PURE function — reads the ACTUAL git diff collected from the sandbox, never
re-checks the plan. This is the Rogue-Agent backstop: an agent that edited
files outside its approved plan (or blew the blast-radius limits) is caught
here even though Gate A passed the plan.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from app.services.gate_a import (
    GateAResult,
    GateViolation,
    glob_matches,
)

# Matches "3 files changed, 10 insertions(+), 2 deletions(-)" and tolerates
# missing parts. Binary lines ("Bin 0 -> 19 bytes") are separate tokens and
# simply don't match this regex — they still count as changed files because
# --name-only lists their paths.
_SHORTSTAT_RE = re.compile(
    r"(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?"
)


def parse_changed_files(name_only_output: str) -> list[str]:
    """Parse `git diff --no-renames --name-only` output into a path list.

    With --no-renames a renamed file appears as BOTH the old and new path,
    which is exactly what a guardrail wants to see.
    """
    return [line.strip() for line in name_only_output.splitlines() if line.strip()]


def parse_shortstat(shortstat_output: str) -> tuple[int, int]:
    """Return (files_changed, total_lines_changed) from --shortstat text.

    Binary-only diffs have no insertions/deletions tokens; the file count
    still parses. Empty diffs yield (0, 0).
    """
    m = _SHORTSTAT_RE.search(shortstat_output or "")
    if not m:
        return 0, 0
    files = int(m.group(1))
    insertions = int(m.group(2) or 0)
    deletions = int(m.group(3) or 0)
    return files, insertions + deletions


@dataclass
class GateBDiff:
    """Raw diff facts collected from the sandbox."""

    changed_files: list[str] = field(default_factory=list)
    files_changed: int = 0
    lines_changed: int = 0


def build_diff(name_only_output: str, shortstat_output: str) -> GateBDiff:
    """Derive GateB inputs from raw git output.

    files_changed prefers the authoritative --shortstat count (covers binary
    files); falls back to the parsed path list length when shortstat is
    missing entirely.
    """
    files, lines = parse_shortstat(shortstat_output)
    changed = parse_changed_files(name_only_output)
    if files == 0 and changed:
        files = len(changed)
    return GateBDiff(changed_files=changed, files_changed=files, lines_changed=lines)


def evaluate_gate_b(
    name_only_output: str,
    shortstat_output: str,
    no_go_zones: list[dict[str, Any] | str],
    max_files_changed: int | None,
    max_lines_changed: int | None,
) -> GateAResult:
    """Check the ACTUAL executed diff against guardrails. No LLM, no plan."""
    diff = build_diff(name_only_output, shortstat_output)
    violations: list[GateViolation] = []

    for zone in no_go_zones:
        pattern = (
            zone if isinstance(zone, str) else (zone.get("filePattern") or zone.get("file_pattern"))
        )
        if not pattern or not str(pattern).strip():
            continue
        for path in diff.changed_files:
            if glob_matches(str(pattern), path):
                violations.append(
                    GateViolation(
                        code="gate_b_no_go_zone",
                        message=f'Gate B: executed change "{path}" matches No-Go Zone "{pattern}"',
                        pattern=str(pattern),
                        file_path=path,
                    )
                )

    if max_files_changed is not None and diff.files_changed > max_files_changed:
        violations.append(
            GateViolation(
                code="gate_b_max_files_changed",
                message=(
                    f"Gate B: actual diff touches {diff.files_changed} file(s), "
                    f"exceeding blast radius limit of {max_files_changed}"
                ),
                estimated=diff.files_changed,
                limit=max_files_changed,
            )
        )

    if max_lines_changed is not None and diff.lines_changed > max_lines_changed:
        violations.append(
            GateViolation(
                code="gate_b_max_lines_changed",
                message=(
                    f"Gate B: actual diff changes {diff.lines_changed} line(s), "
                    f"exceeding blast radius limit of {max_lines_changed}"
                ),
                estimated=diff.lines_changed,
                limit=max_lines_changed,
            )
        )

    return GateAResult(passed=not violations, violations=violations)
