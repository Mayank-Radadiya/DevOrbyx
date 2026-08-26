"""Gate A — pure, deterministic plan checker (Tasks 75/78).

NO LLM calls, NO I/O. Takes an already-generated plan payload plus the repo's
guardrail configuration and returns violations. The Temporal workflow decides
what to do with the result (Task 76).

Glob semantics (documented, deterministic):
- ``**`` matches across path separators (any sequence including ``/``)
- ``*`` matches within a single path segment (no ``/``)
- ``?`` matches one character except ``/``
- everything else is literal
"""

import re
from dataclasses import dataclass, field
from typing import Any

__all__ = ["GateViolation", "GateAResult", "evaluate_gate_a", "glob_to_regex"]


@dataclass(frozen=True)
class GateViolation:
    """A single reason the plan was rejected."""

    code: str  # 'no_go_zone' | 'max_files_changed' | 'max_lines_changed'
    message: str
    # Extra context for UI display / tests:
    pattern: str | None = None
    file_path: str | None = None
    estimated: int | None = None
    limit: int | None = None

    def as_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"code": self.code, "message": self.message}
        for k in ("pattern", "file_path"):
            v = getattr(self, k)
            if v is not None:
                out[k] = v
        if self.estimated is not None:
            out["estimated"] = self.estimated
        if self.limit is not None:
            out["limit"] = self.limit
        return out


@dataclass
class GateAResult:
    passed: bool = True
    violations: list[GateViolation] = field(default_factory=list)


def _split_brace_alts(segment: str) -> list[str]:
    """Split a segment on top-level ``{a,b}`` alternatives (non-nested).

    Returns [segment] unchanged when no top-level brace group exists.
    """
    start = segment.find("{")
    if start == -1:
        return [segment]
    end = segment.find("}", start + 1)
    if end == -1:
        return [segment]
    alts = segment[start + 1 : end].split(",")
    prefix, suffix = segment[:start], segment[end + 1 :]
    out: list[str] = []
    for alt in alts:
        out.extend(_split_brace_alts(prefix + alt + suffix))
    return out


def _compile_segment(segment: str) -> str:
    """Translate one glob segment (no '/' inside) to a regex fragment."""
    alts = _split_brace_alts(segment)
    if len(alts) > 1:
        return "(?:" + "|".join(_compile_segment(a) for a in alts) + ")"
    out: list[str] = []
    i = 0
    while i < len(segment):
        ch = segment[i]
        if ch == "*":
            out.append(r"[^/]*")
        elif ch == "?":
            out.append(r"[^/]")
        elif ch in r"\^$.|+()[]{}":
            out.append(re.escape(ch))
        else:
            out.append(ch)
        i += 1
    return "".join(out)


def glob_to_regex(pattern: str) -> re.Pattern[str]:
    """Compile a guardrail glob into an anchored regex."""
    normalized = pattern.strip().lstrip("./")
    parts = normalized.split("/")
    regex_parts: list[str] = []
    for part in parts:
        if part == "**":
            regex_parts.append(r"(?:[^/]+/)*[^/]*")
        else:
            regex_parts.append(_compile_segment(part))
    # Join with '/', allowing '**' to absorb separators cleanly.
    joined = "/".join(regex_parts)
    joined = joined.replace("(?:[^/]+/)*[^/]*/", "(?:[^/]+/)*")
    return re.compile(rf"^{joined}$")


def _normalize(path: str) -> str:
    return path.strip().lstrip("./")


def glob_matches(pattern: str, path: str) -> bool:
    """Does a file path match a guardrail glob?"""
    try:
        rx = glob_to_regex(pattern)
    except re.error:
        # Invalid pattern stored before validation existed: fail CLOSED.
        return True
    return rx.match(_normalize(path)) is not None


def _plan_files(plan_payload: dict[str, Any]) -> list[tuple[int, str]]:
    """Collect (step_index, file) pairs from a camelCase plan payload."""
    files: list[tuple[int, str]] = []
    for si, step in enumerate(plan_payload.get("steps") or []):
        if not isinstance(step, dict):
            continue
        raw = step.get("filesToModify")
        if raw is None:  # legacy plans persisted before the Task 67 rename
            raw = step.get("files")
        for f in raw or []:
            if isinstance(f, str) and f.strip():
                files.append((si, f))
    return files


def evaluate_gate_a(
    plan_payload: dict[str, Any],
    no_go_zones: list[dict[str, Any] | str],
    max_files_changed: int | None,
    max_lines_changed: int | None,
) -> GateAResult:
    """Deterministic Gate A check. ``no_go_zones`` items are either plain
    pattern strings (DB column values) or dicts with a 'filePattern' key.

    Boundary semantics: a plan AT the limit passes (violation only when
    strictly greater than the configured maximum).
    """
    violations: list[GateViolation] = []

    plan_files = _plan_files(plan_payload)

    # Check 1 — No-Go Zone globs against every planned file.
    for zone in no_go_zones or []:
        if isinstance(zone, str):
            pattern = zone
        else:
            pattern = zone.get("filePattern") or zone.get("file_pattern")
        if not isinstance(pattern, str) or not pattern.strip():
            continue
        for step_idx, f in plan_files:
            if glob_matches(pattern, f):
                violations.append(
                    GateViolation(
                        code="no_go_zone",
                        message=(f'Step {step_idx + 1}: "{f}" matches No-Go Zone "{pattern}"'),
                        pattern=pattern,
                        file_path=f,
                    )
                )

    # Check 2 — estimated total files vs max_files_changed.
    est_files = plan_payload.get("estimatedTotalFiles")
    if est_files is None:
        est_files = plan_payload.get("estimated_total_files")
    if (
        isinstance(max_files_changed, int)
        and isinstance(est_files, int)
        and est_files > max_files_changed
    ):
        violations.append(
            GateViolation(
                code="max_files_changed",
                message=(
                    f"Plan touches ~{est_files} files, exceeding the "
                    f"blast-radius limit of {max_files_changed}"
                ),
                estimated=est_files,
                limit=max_files_changed,
            )
        )

    # Check 3 — estimated total lines vs max_lines_changed.
    est_lines = plan_payload.get("estimatedTotalLines")
    if est_lines is None:
        est_lines = plan_payload.get("estimated_total_lines")
    if (
        isinstance(max_lines_changed, int)
        and isinstance(est_lines, int)
        and est_lines > max_lines_changed
    ):
        violations.append(
            GateViolation(
                code="max_lines_changed",
                message=(
                    f"Plan changes ~{est_lines} lines, exceeding the "
                    f"blast-radius limit of {max_lines_changed}"
                ),
                estimated=est_lines,
                limit=max_lines_changed,
            )
        )

    return GateAResult(passed=len(violations) == 0, violations=violations)
