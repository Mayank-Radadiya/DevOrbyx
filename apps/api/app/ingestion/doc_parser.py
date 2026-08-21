import logging
import os
import re
from pathlib import Path
from typing import Any

from app.ingestion.chunker import should_skip_dir

logger = logging.getLogger("devorbyx.ingestion.doc_parser")

# -----------------------------------------------------------------------------
# Configuration Constants
# -----------------------------------------------------------------------------

# Standard root-level documentation files (case-insensitive matching applied).
STANDARD_DOC_FILES: set[str] = {
    "readme.md",
    "readme.markdown",
    "contributing.md",
    "contributing.markdown",
    "architecture.md",
    "architecture.markdown",
    "changelog.md",
    "changelog.markdown",
    "security.md",
    "security.markdown",
}

# Project guidelines & rules files that may live inside dot-directories.
GUIDELINE_DOC_PATHS: set[str] = {
    ".devorbit/rules.md",
    ".devorbit/rules.markdown",
    ".cursorrules",
    ".github/copilot-instructions.md",
    ".github/copilot-instructions.markdown",
}

# Directories traversed recursively for additional markdown docs.
DOC_DIRECTORIES: set[str] = {"docs", "documentation"}

MAX_DOC_FILE_SIZE_BYTES = 1024 * 1024  # 1 MB cap per documentation file
MAX_SECTION_CHARS = 4000  # ~1000 tokens; aligns with embedding token threshold
CHANGELOG_MAX_RELEASE_SECTIONS = 3

MARKDOWN_HEADER_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")

# Hidden credential directories never entered even if they contain *.md files.
SENSITIVE_DIR_NAMES: set[str] = {
    "secrets",
    "credentials",
    "keys",
    "private",
    ".ssh",
    ".aws",
    ".gnupg",
    "certs",
    "certificates",
    "passwords",
}

DOC_CHUNK_TYPE = "doc"


# -----------------------------------------------------------------------------
# Discovery & Classification
# -----------------------------------------------------------------------------


def is_sensitive_doc_path(rel_path: Path) -> bool:
    """Return True when a candidate doc path touches env/credential material."""
    for part in rel_path.parts:
        lowered = part.lower()
        if lowered.startswith(".env"):
            return True
        if lowered in SENSITIVE_DIR_NAMES:
            return True
        if any(
            lowered.endswith(ext) for ext in (".pem", ".key", ".pkcs12", ".pfx", ".kdbx", ".p12")
        ):
            return True
    return False


def classify_doc_category(rel_path: Path) -> str:
    """Classify a documentation file into a category for Brain search & filtering.

    Categories:
    - 'rules': coding conventions, guidelines (.cursorrules, rules.md, copilot-instructions.md)
    - 'architecture': architectural designs, system structure, RFCs, ADRs (architecture.md)
    - 'changelog': release notes and changelogs (changelog.md, history.md, releases.md)
    - 'setup': setup, contributing, security (readme.md, contributing.md, security.md)
    - 'general': all other documentation files (e.g. api docs, guides, tutorials)
    """

    name = rel_path.name.lower()
    path_str = rel_path.as_posix().lower()

    if (
        name == ".cursorrules"
        or "rules" in name
        or "copilot-instructions" in name
        or "guideline" in name
        or "convention" in name
        or "standards" in path_str
    ):
        return "rules"

    if (
        "architecture" in name
        or "design" in name
        or "adr" in name
        or "rfc" in name
        or "system" in name
    ):
        return "architecture"

    if "changelog" in name or "history" in name or "releases" in name:
        return "changelog"

    if name in {
        "readme.md",
        "readme.markdown",
        "contributing.md",
        "contributing.markdown",
        "security.md",
        "security.markdown",
    } or any(
        token in name for token in ("setup", "install", "getting-started", "quickstart", "deploy")
    ):
        return "setup"

    return "general"


def find_doc_files(clone_root: Path | str) -> list[Path]:
    """Locate all target documentation files under a cloned repository root.

    Targets:
    1. Standard root-level docs (README.md, CONTRIBUTING.md, ARCHITECTURE.md,
       CHANGELOG.md, SECURITY.md, etc., case-insensitively).
    2. Explicit guideline paths (.cursorrules, .devorbit/rules.md,
       .github/copilot-instructions.md, etc.).
    3. Every *.md / *.markdown file under docs/ or documentation/.

    Sensitive paths (e.g. .env, secrets/, credentials/) are strictly excluded.
    Files exceeding MAX_DOC_FILE_SIZE_BYTES are skipped.
    """
    root_path = Path(clone_root).resolve()
    if not root_path.exists() or not root_path.is_dir():
        raise FileNotFoundError(f"Directory '{clone_root}' does not exist.")

    candidates: list[Path] = []

    # 1. Scan root level for standard doc files (case-insensitive check)
    try:
        for entry in root_path.iterdir():
            if entry.is_file():
                if entry.name.lower() in STANDARD_DOC_FILES:
                    candidates.append(entry)
    except Exception as exc:
        logger.warning("Error reading root directory %s: %s", root_path, exc)

    # 2. Check explicit guideline paths
    for rel in GUIDELINE_DOC_PATHS:
        candidate_path = root_path / rel
        if candidate_path.is_file():
            candidates.append(candidate_path)

    # Also check any .md files under .devorbit/ if it exists
    devorbit_dir = root_path / ".devorbit"
    if devorbit_dir.is_dir():
        for entry in devorbit_dir.iterdir():
            if entry.is_file() and entry.suffix.lower() in (".md", ".markdown"):
                candidates.append(entry)

    # 3. Recursively traverse docs and documentation directories
    for dir_name in DOC_DIRECTORIES:
        for current_entry in root_path.iterdir():
            if current_entry.is_dir() and current_entry.name.lower() == dir_name:
                for current_dir, dirs, files in os.walk(current_entry):
                    dirs[:] = [
                        d
                        for d in dirs
                        if not should_skip_dir(d) and d.lower() not in SENSITIVE_DIR_NAMES
                    ]
                    for file_name in files:
                        lower_f = file_name.lower()
                        if lower_f.endswith(".md") or lower_f.endswith(".markdown"):
                            candidates.append(Path(current_dir) / file_name)

    unique: dict[Path, None] = {}
    for path in candidates:
        try:
            if not path.is_file() or path.stat().st_size > MAX_DOC_FILE_SIZE_BYTES:
                continue
            rel_path = path.relative_to(root_path)
            if is_sensitive_doc_path(rel_path):
                logger.debug("Skipping sensitive doc path: %s", rel_path)
                continue
            unique[path] = None
        except Exception as exc:
            logger.debug("Skipping unreadable or invalid doc path %s: %s", path, exc)

    return sorted(unique, key=lambda p: p.relative_to(root_path).as_posix())


# -----------------------------------------------------------------------------
# Hierarchical Markdown Parsing
# -----------------------------------------------------------------------------


def parse_markdown_sections(
    text: str,
) -> list[tuple[list[str], str, int, int]]:
    """Split markdown text into sections at #, ##, ###, ####, #####, ###### header boundaries.

    Code blocks delimited by ``` or ~~~ are protected so comments starting with #
    inside code blocks are not treated as Markdown headers.

    Returns list of tuples: (header_path breadcrumb titles, section body text,
    start_line, end_line) with 1-indexed inclusive line numbers covering the
    header line through the last body line. Preamble before the first header
    uses an empty header_path.
    """
    lines = text.splitlines()
    sections: list[tuple[list[str], str, int, int]] = []

    header_stack: list[tuple[int, str]] = []
    body_buf: list[str] = []
    section_start = 1

    def close_section(end_line: int) -> None:
        body = "\n".join(body_buf).strip("\n")
        header_path = [title for _, title in header_stack]
        sections.append((header_path, body, section_start, max(section_start, end_line)))

    in_code_fence = False
    fence_char = ""

    for idx, line in enumerate(lines):
        stripped = line.strip()
        # Track fenced code block boundaries
        if stripped.startswith("```") or stripped.startswith("~~~"):
            fence = stripped[:3]
            if not in_code_fence:
                in_code_fence = True
                fence_char = fence
            elif fence == fence_char:
                in_code_fence = False
                fence_char = ""

        if not in_code_fence:
            match = MARKDOWN_HEADER_RE.match(line)
            if match:
                close_section(idx)  # Close previous section
                level, title = len(match.group(1)), match.group(2).strip()
                while header_stack and header_stack[-1][0] >= level:
                    header_stack.pop()
                header_stack.append((level, title))

                body_buf = []
                section_start = idx + 1  # 1-indexed line for header
                continue

        body_buf.append(line)

    close_section(len(lines))
    return sections


def split_body_chunks(
    body: str,
    start_line: int,
    max_chars: int = MAX_SECTION_CHARS,
) -> list[tuple[str, int, int]]:
    """Split oversized section body into paragraph-accumulated windows.

    Returns list of (chunk_text, start_line, end_line) with 1-indexed inclusive
    line numbers relative to the original file.
    """
    if not body.strip():
        return []

    lines = body.splitlines()
    if len(body) <= max_chars:
        return [(body.strip(), start_line, start_line + max(0, len(lines) - 1))]

    # Group lines into paragraphs (preserving exact line indices)
    paragraphs: list[tuple[list[str], int, int]] = []
    current_para: list[str] = []
    para_start = start_line

    for idx, line in enumerate(lines):
        line_num = start_line + idx
        if not line.strip():
            if current_para:
                paragraphs.append((current_para, para_start, line_num - 1))
                current_para = []
        else:
            if not current_para:
                para_start = line_num
            current_para.append(line)

    if current_para:
        paragraphs.append((current_para, para_start, start_line + len(lines) - 1))

    chunks: list[tuple[str, int, int]] = []
    window_paras: list[list[str]] = []
    window_start = start_line
    window_end = start_line
    window_chars = 0

    def flush_window() -> None:
        nonlocal window_paras, window_chars, window_start, window_end
        if window_paras:
            text = "\n\n".join("\n".join(p) for p in window_paras).strip()
            if text:
                chunks.append((text, window_start, window_end))
        window_paras = []
        window_chars = 0

    for para_lines, p_start, p_end in paragraphs:
        para_text = "\n".join(para_lines)
        # If a single paragraph is larger than max_chars, split it by lines
        if len(para_text) > max_chars:
            flush_window()
            sub_lines: list[str] = []
            sub_start = p_start
            sub_chars = 0
            for l_idx, s_line in enumerate(para_lines):
                cur_l_num = p_start + l_idx
                if sub_lines and sub_chars + len(s_line) + 1 > max_chars:
                    sub_text = "\n".join(sub_lines).strip()
                    if sub_text:
                        chunks.append((sub_text, sub_start, cur_l_num - 1))
                    sub_lines = []
                    sub_chars = 0
                    sub_start = cur_l_num
                sub_lines.append(s_line)
                sub_chars += len(s_line) + 1
            if sub_lines:
                sub_text = "\n".join(sub_lines).strip()
                if sub_text:
                    chunks.append((sub_text, sub_start, p_end))
            continue

        sep_len = 2 if window_paras else 0
        if window_paras and window_chars + len(para_text) + sep_len > max_chars:
            flush_window()

        if not window_paras:
            window_start = p_start
        window_paras.append(para_lines)
        window_end = p_end
        window_chars += len(para_text) + sep_len

    flush_window()
    return chunks


def _cap_changelog_sections(
    sections: list[tuple[list[str], str, int, int]],
) -> list[tuple[list[str], str, int, int]]:
    """Keep changelog preamble plus only the most recent release sections.

    Limits changelog ingestion to top CHANGELOG_MAX_RELEASE_SECTIONS release sections
    to avoid saturating vector storage with historical release notes.
    """
    if not sections:
        return []

    preamble: list[tuple[list[str], str, int, int]] = []
    releases: list[tuple[list[str], str, int, int]] = []

    # Detect if sections have nested subheaders (e.g. ['Changelog', '[1.0.0]'])
    has_nested = any(len(s[0]) > 1 for s in sections)

    for s in sections:
        header_path = s[0]
        if not header_path:
            preamble.append(s)
        elif has_nested and len(header_path) == 1:
            # Document title header (e.g. '# Changelog')
            preamble.append(s)
        else:
            releases.append(s)

    return preamble + releases[:CHANGELOG_MAX_RELEASE_SECTIONS]


# -----------------------------------------------------------------------------
# Main Public Interface
# -----------------------------------------------------------------------------


def extract_doc_chunks(clone_root: Path | str) -> list[dict[str, Any]]:
    """Extract structured documentation chunks from a cloned repository.

    Each chunk dict carries chunk_type='doc', a 'Context:' breadcrumb prefix,
    plus header_path/doc_category metadata fields which flow into the
    embeddings JSONB metadata via embedder.build_chunk_metadata passthrough.
    """
    root_path = Path(clone_root).resolve()
    chunks: list[dict[str, Any]] = []

    for doc_file in find_doc_files(root_path):
        rel_path = doc_file.relative_to(root_path)
        rel_posix = rel_path.as_posix()

        try:
            content = doc_file.read_text(encoding="utf-8", errors="replace")
        except Exception as exc:
            logger.warning("Could not read doc file %s: %s", rel_posix, exc)
            continue

        if not content.strip():
            continue

        category = classify_doc_category(rel_path)
        sections = parse_markdown_sections(content)
        if category == "changelog":
            sections = _cap_changelog_sections(sections)

        crumb_root = rel_path.name
        for header_path, body, start_line, _end_line in sections:
            if not body.strip():
                continue
            body_start_line = start_line + 1 if header_path else start_line
            pieces = split_body_chunks(body, start_line=body_start_line)
            breadcrumb = " > ".join([crumb_root, *header_path]) if header_path else crumb_root
            for piece_text, piece_start, piece_end in pieces:
                chunks.append(
                    {
                        "file_path": rel_posix,
                        "chunk_text": f"Context: {breadcrumb}\n\n{piece_text}",
                        "start_line": piece_start,
                        "end_line": piece_end,
                        "chunk_type": DOC_CHUNK_TYPE,
                        "header_path": list(header_path),
                        "doc_category": category,
                    }
                )

    logger.info(
        "Extracted %d documentation chunks from %d target areas in %s",
        len(chunks),
        len({c["file_path"] for c in chunks}),
        root_path,
    )
    return chunks
