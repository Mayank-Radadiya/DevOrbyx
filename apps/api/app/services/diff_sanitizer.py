import logging
import re
from pathlib import Path

from app.schemas.pr_review import PRDiffResult

logger = logging.getLogger("devorbyx.services.diff_sanitizer")

DEFAULT_MAX_TOKENS = 30000
CHARS_PER_TOKEN = 4

LOCKFILE_NAMES: set[str] = {
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "poetry.lock",
    "uv.lock",
    "gemfile.lock",
    "cargo.lock",
    "composer.lock",
    "go.sum",
    "shrinkwrap.yaml",
    "pipfile.lock",
}

GENERATED_OR_MINIFIED_EXTENSIONS: set[str] = {
    ".min.js",
    ".min.css",
    ".map",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".ico",
    ".svg",
    ".pdf",
    ".zip",
    ".tar",
    ".gz",
    ".woff",
    ".woff2",
    ".ttf",
    ".eot",
}

DIFF_GIT_HEADER_RE = re.compile(r"^diff --git a/(.+?) b/(.+?)$", re.MULTILINE)
DIFF_PLUS_HEADER_RE = re.compile(r"^\+\+\+ b/(.+?)$", re.MULTILINE)
DIFF_MINUS_HEADER_RE = re.compile(r"^--- a/(.+?)$", re.MULTILINE)


def extract_file_path_from_diff_header(diff_block: str) -> str:
    """Extracts the primary target file path from a unified diff block."""
    lines = diff_block.strip().splitlines()
    for line in lines:
        git_match = re.match(r"^diff --git a/(.+?) b/(.+?)$", line)
        if git_match:
            return git_match.group(2).strip()

        plus_match = re.match(r"^\+\+\+ (?:b/)?(.+?)$", line)
        if plus_match and plus_match.group(1) != "/dev/null":
            return plus_match.group(1).strip()

        minus_match = re.match(r"^--- (?:a/)?(.+?)$", line)
        if minus_match and minus_match.group(1) != "/dev/null":
            return minus_match.group(1).strip()

    return "unknown"


def is_lockfile_or_generated(file_path: str) -> bool:
    """Returns True if the file is a dependency lockfile or generated/binary asset."""
    p = Path(file_path.strip())
    name_lower = p.name.lower()

    if name_lower in LOCKFILE_NAMES:
        return True

    for ext in GENERATED_OR_MINIFIED_EXTENSIONS:
        if name_lower.endswith(ext):
            return True

    return False


def split_diff_into_file_blocks(raw_diff: str) -> list[str]:
    """Splits a multi-file unified git diff into individual file diff blocks."""
    if not raw_diff.strip():
        return []

    lines = raw_diff.splitlines(keepends=True)
    blocks: list[str] = []
    current_block: list[str] = []

    for line in lines:
        if line.startswith("diff --git ") and current_block:
            blocks.append("".join(current_block))
            current_block = [line]
        else:
            current_block.append(line)

    if current_block:
        blocks.append("".join(current_block))

    return blocks


def sanitize_and_truncate_diff(
    raw_diff: str,
    max_tokens: int = DEFAULT_MAX_TOKENS,
) -> PRDiffResult:
    """Sanitizes raw unified PR diffs by stripping irrelevant lockfiles and binaries,

    and enforces a token limit (truncating if the diff exceeds max_tokens).
    """
    raw_char_count = len(raw_diff)
    if not raw_diff.strip():
        return PRDiffResult(
            diff="",
            files_changed=[],
            is_truncated=False,
            total_files=0,
            raw_char_count=0,
            sanitized_char_count=0,
        )

    file_blocks = split_diff_into_file_blocks(raw_diff)
    valid_blocks: list[tuple[str, str]] = []  # (file_path, block_text)
    files_changed: list[str] = []

    for block in file_blocks:
        file_path = extract_file_path_from_diff_header(block)

        # 1. Skip lockfiles and generated assets
        if is_lockfile_or_generated(file_path):
            logger.debug("Skipping lockfile or generated diff: %s", file_path)
            continue

        # 2. Skip binary files
        if "Binary files " in block and " differ" in block or "GIT binary patch" in block:
            logger.debug("Skipping binary file diff: %s", file_path)
            continue

        valid_blocks.append((file_path, block))
        if file_path not in files_changed:
            files_changed.append(file_path)

    if not valid_blocks:
        return PRDiffResult(
            diff="",
            files_changed=[],
            is_truncated=False,
            total_files=0,
            raw_char_count=raw_char_count,
            sanitized_char_count=0,
        )

    # 3. Calculate length and apply truncation if exceeding token limit
    max_chars = max_tokens * CHARS_PER_TOKEN
    truncation_notice = (
        f"\n\n[Diff truncated: exceeded maximum token limit of {max_tokens} tokens. "
        f"Only showing partial changes.]"
    )
    notice_chars = len(truncation_notice)
    effective_max_chars = max(100, max_chars - notice_chars)

    total_chars = sum(len(b[1]) for b in valid_blocks)

    if total_chars <= max_chars:
        final_diff = "".join(b[1] for b in valid_blocks).strip()
        return PRDiffResult(
            diff=final_diff,
            files_changed=files_changed,
            is_truncated=False,
            total_files=len(files_changed),
            raw_char_count=raw_char_count,
            sanitized_char_count=len(final_diff),
        )

    # Truncate while preserving as many whole file diffs as possible
    accumulated_blocks: list[str] = []
    accumulated_chars = 0
    included_files: list[str] = []

    for file_path, block in valid_blocks:
        block_len = len(block)
        if accumulated_chars + block_len <= effective_max_chars:
            accumulated_blocks.append(block)
            accumulated_chars += block_len
            if file_path not in included_files:
                included_files.append(file_path)
        else:
            # Partial file slice if budget permits
            remaining = effective_max_chars - accumulated_chars
            if remaining > 200:
                partial = block[:remaining]
                # Ensure we don't cut in the middle of a header line if possible
                last_newline = partial.rfind("\n")
                if last_newline > 0:
                    partial = partial[:last_newline]
                accumulated_blocks.append(partial)
                accumulated_chars += len(partial)
                if file_path not in included_files:
                    included_files.append(file_path)
            break

    final_diff = ("".join(accumulated_blocks).strip() + truncation_notice).strip()
    return PRDiffResult(
        diff=final_diff,
        files_changed=included_files,
        is_truncated=True,
        truncation_reason=f"Exceeded maximum token limit of {max_tokens} tokens.",
        total_files=len(included_files),
        raw_char_count=raw_char_count,
        sanitized_char_count=len(final_diff),
    )
