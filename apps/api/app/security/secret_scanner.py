"""Deterministic leaked-secret scanner for pushed commits (Epic 23, Task 130).

Complements the LLM-based guardrail engine with fast, deterministic detection of
hardcoded credentials: provider-specific regex rules plus Shannon-entropy analysis
of string assignments.

Security constraints enforced here:
- Zero-Retention: findings never carry the raw secret, only a truncated hint
  (e.g. ``AKIA...XXXX``) safe to persist and render in the dashboard.
- ReDoS/OOM safety: every regex is bounded with single-quantifier character
  classes (no nested quantifiers / catastrophic backtracking), input is scanned
  line-by-line, and oversized inputs are rejected outright.
"""

import hashlib
import math
import re
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum

# Upper bound on chars of diff text scanned in one pass (governance cap).
MAX_DIFF_CHARS = 1_000_000


class SecretType(StrEnum):
    AWS_ACCESS_KEY = "AWS_ACCESS_KEY"
    GITHUB_PAT = "GITHUB_PAT"
    STRIPE_SECRET_KEY = "STRIPE_SECRET_KEY"
    SLACK_WEBHOOK = "SLACK_WEBHOOK"
    RSA_PRIVATE_KEY = "RSA_PRIVATE_KEY"
    HIGH_ENTROPY_STRING = "HIGH_ENTROPY_STRING"


@dataclass(frozen=True)
class SecretFinding:
    """A detected leak. Carries location metadata + truncated hint, never the raw value."""

    file_path: str
    line_number: int
    secret_type: str
    hint: str


# Strictly bounded patterns — fixed-width/bounded quantifiers over non-overlapping
# character classes; no alternation inside repetition, so backtracking stays linear.
_REGEX_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        SecretType.AWS_ACCESS_KEY,
        re.compile(r"(?:^|[^\w])((?:AKIA|ASIA)[A-Z0-9]{16})(?:[^\w]|$)"),
    ),
    (
        SecretType.GITHUB_PAT,
        re.compile(r"(?:^|[^\w])(gh[pousr]_[A-Za-z0-9]{36,255})(?:[^\w]|$)"),
    ),
    (
        SecretType.STRIPE_SECRET_KEY,
        re.compile(r"(?:^|[^\w])((?:sk|rk)_live_[A-Za-z0-9]{24,99})(?:[^\w]|$)"),
    ),
    (
        SecretType.SLACK_WEBHOOK,
        re.compile(
            r"(https://hooks\.slack\.com/services/T[A-Za-z0-9_]{8,14}"
            r"/B[A-Za-z0-9_]{8,14}/[A-Za-z0-9]{20,40})"
        ),
    ),
    (
        SecretType.RSA_PRIVATE_KEY,
        re.compile(r"(-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----)"),
    ),
)

# Quoted string assignments whose variable name looks credential-bearing.
_ENTROPY_ASSIGNMENT_RE = re.compile(
    r"(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|auth)"
    r"[A-Za-z0-9_-]*\s*[:=]\s*[\"']([^\"'\n]{8,512})[\"']",
    re.IGNORECASE,
)

# Entropy threshold: flag strings of 20+ chars above this bits-per-char level.
# 4.0 keeps conversational text (~3.5) out while catching randomly generated
# credentials (~4.3+ for mixed alphabets); a stricter 4.5 misses the spec's own
# 20-char example strings, whose ceiling is log2(20) ≈ 4.32.
ENTROPY_THRESHOLD = 4.0
ENTROPY_MIN_LENGTH = 20

# Test fixtures & mocks routinely contain fake secrets — skip to reduce alert fatigue.
IGNORED_PATH_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\.(test|spec)\.[cm]?[jt]sx?$", re.IGNORECASE),
    re.compile(r"(?:^|/)(?:mocks?|fixtures?|__tests?__|test_fixtures)/(?:|$)", re.IGNORECASE),
)

# Well-known non-secret placeholders that would otherwise trip the entropy rule.
_PLACEHOLDER_VALUES = frozenset(
    {
        "xxxxxxxxxxxxxxxxxxxxxxxx",
        "your-api-key-here-0000000000",
        "changeme-changeme-changeme",
    }
)


def calculate_shannon_entropy(data: str) -> float:
    """Shannon entropy in bits per character; empty strings have zero entropy."""
    if not data:
        return 0.0
    freq: dict[str, int] = {}
    for ch in data:
        freq[ch] = freq.get(ch, 0) + 1
    length = len(data)
    return -sum((count / length) * math.log2(count / length) for count in freq.values())


def is_high_entropy_string(value: str) -> bool:
    """True when a string looks randomly generated: 20+ chars with entropy above threshold."""
    if len(value) < ENTROPY_MIN_LENGTH:
        return False
    if value.lower() in _PLACEHOLDER_VALUES:
        return False
    return calculate_shannon_entropy(value) > ENTROPY_THRESHOLD


def secret_hint(value: str) -> str:
    """Builds a storage-safe truncated hint ('ABCD...WXYZ'). Never returns the full value."""
    if len(value) <= 8:
        # Too short to truncate safely — hash instead of leaking the value.
        return f"#sha1:{hashlib.sha1(value.encode()).hexdigest()[:10]}"
    return f"{value[:4]}...{value[-4:]}"


def is_ignored_path(file_path: str) -> bool:
    """Skips test/spec files and mock/fixture directories to cut false positives."""
    normalized = file_path.replace("\\", "/").lstrip("./")
    return any(pattern.search(normalized) for pattern in IGNORED_PATH_PATTERNS)


def _iter_added_lines(diff_text: str) -> Iterator[tuple[str, int, str]]:
    """Yields (file_path, line_number, content) for each added line in a unified diff."""
    current_file = ""
    line_no = 0
    hunk_header = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)")
    for raw_line in diff_text.splitlines():
        if raw_line.startswith("+++ "):
            # Prefer b/-relative path; fall back to /dev/null marker handling.
            path = raw_line[4:].split("\t")[0].strip()
            current_file = path[2:] if path.startswith("b/") else path
            continue
        match = hunk_header.match(raw_line)
        if match:
            line_no = int(match.group(1)) - 1
            continue
        diff_meta_prefixes = (
            "diff --git",
            "index ",
            "--- ",
            "new file",
            "deleted file",
            "similarity",
            "rename ",
            "old mode",
            "new mode",
        )
        if not current_file or raw_line.startswith(diff_meta_prefixes):
            continue
        if raw_line.startswith("+"):
            line_no += 1
            yield current_file, line_no, raw_line[1:]
        elif raw_line.startswith("-") or raw_line.startswith("\\"):
            continue
        else:
            line_no += 1


def scan_line(file_path: str, line_number: int, line: str) -> Iterator[SecretFinding]:
    """Runs every detection rule against one line of source text."""
    for secret_type, pattern in _REGEX_RULES:
        for match in pattern.finditer(line):
            yield SecretFinding(
                file_path=file_path,
                line_number=line_number,
                secret_type=str(secret_type),
                hint=secret_hint(match.group(1)),
            )

    for match in _ENTROPY_ASSIGNMENT_RE.finditer(line):
        value = match.group(1)
        if is_high_entropy_string(value):
            yield SecretFinding(
                file_path=file_path,
                line_number=line_number,
                secret_type=str(SecretType.HIGH_ENTROPY_STRING),
                hint=secret_hint(value),
            )


def scan_diff(diff_text: str) -> list[SecretFinding]:
    """Scans all added lines of a unified git diff for leaked secrets.

    Enforces MAX_DIFF_CHARS (governance cap against ReDoS/OOM on huge pushes),
    skips test/mock/fixture paths, and dedupes identical findings.
    """
    if len(diff_text) > MAX_DIFF_CHARS:
        raise ValueError(
            f"Diff exceeds maximum scannable size ({len(diff_text)} > {MAX_DIFF_CHARS} chars)"
        )

    seen: set[tuple[str, int, str]] = set()
    findings: list[SecretFinding] = []
    for file_path, line_number, line in _iter_added_lines(diff_text):
        if is_ignored_path(file_path):
            continue
        for finding in scan_line(file_path, line_number, line):
            key = (finding.file_path, finding.line_number, finding.secret_type)
            if key not in seen:
                seen.add(key)
                findings.append(finding)
    return findings
