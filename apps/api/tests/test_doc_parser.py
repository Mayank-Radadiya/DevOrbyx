import os
import shutil
import tempfile
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest

from app.activities.ingestion import extract_and_embed_docs
from app.ingestion.doc_parser import (
    CHANGELOG_MAX_RELEASE_SECTIONS,
    DOC_CHUNK_TYPE,
    classify_doc_category,
    extract_doc_chunks,
    find_doc_files,
    is_sensitive_doc_path,
    parse_markdown_sections,
    split_body_chunks,
)


@pytest.fixture
def temp_docs_repo():
    """Creates a temporary repository directory with various doc and non-doc files."""
    temp_dir = tempfile.mkdtemp(prefix="test_docs_repo_")
    root = Path(temp_dir)

    # 1. Standard docs
    (root / "README.md").write_text(
        "# Project Overview\n\nWelcome to the project.\n", encoding="utf-8"
    )
    (root / "CONTRIBUTING.md").write_text(
        "# Contributing\n\nGuidelines for pull requests.\n", encoding="utf-8"
    )
    (root / "ARCHITECTURE.md").write_text(
        "# Overview\nHigh level architecture.\n\n"
        "## Database\nPostgreSQL schema details.\n\n"
        "### Caching Layer\nRedis cache setup.\n",
        encoding="utf-8",
    )
    (root / "CHANGELOG.md").write_text(
        "# Changelog\n\nAll notable changes.\n\n"
        "## [1.3.0] - 2026-08-01\n- Feature 3\n\n"
        "## [1.2.0] - 2026-07-01\n- Feature 2\n\n"
        "## [1.1.0] - 2026-06-01\n- Feature 1\n\n"
        "## [1.0.0] - 2026-05-01\n- Initial release\n",
        encoding="utf-8",
    )

    (root / "SECURITY.md").write_text(
        "# Security Policy\n\nReport vulnerabilities here.\n", encoding="utf-8"
    )

    # 2. Project guidelines & rules
    (root / ".cursorrules").write_text(
        "Use TypeScript strict mode and snake_case for Python.\n", encoding="utf-8"
    )
    devorbit_dir = root / ".devorbit"
    devorbit_dir.mkdir(parents=True, exist_ok=True)
    (devorbit_dir / "rules.md").write_text(
        "# Team Conventions\n\nAlways write unit tests.\n", encoding="utf-8"
    )

    github_dir = root / ".github"
    github_dir.mkdir(parents=True, exist_ok=True)
    (github_dir / "copilot-instructions.md").write_text(
        "# Copilot Rules\n\nFollow clean architecture.\n", encoding="utf-8"
    )

    # 3. Directory docs
    docs_dir = root / "docs" / "setup"
    docs_dir.mkdir(parents=True, exist_ok=True)
    (docs_dir / "installation.md").write_text(
        "# Installation\n\nRun pip install.\n", encoding="utf-8"
    )

    documentation_dir = root / "documentation" / "api"
    documentation_dir.mkdir(parents=True, exist_ok=True)
    (documentation_dir / "routes.md").write_text(
        "# API Routes\n\nDetails on endpoints.\n", encoding="utf-8"
    )

    # 4. Files that should be ignored
    src_dir = root / "src"
    src_dir.mkdir(parents=True, exist_ok=True)
    (src_dir / "main.py").write_text("print('hello')\n", encoding="utf-8")
    (root / "package-lock.json").write_text("{}", encoding="utf-8")
    (root / "logo.png").write_bytes(b"\x89PNG\r\n\x1a\n")

    # 5. Sensitive files that MUST be strictly excluded
    (root / ".env").write_text("SECRET_KEY=12345\n", encoding="utf-8")
    (root / ".env.example").write_text("SECRET_KEY=dummy\n", encoding="utf-8")
    secrets_dir = root / "secrets"
    secrets_dir.mkdir(parents=True, exist_ok=True)
    (secrets_dir / "keys.md").write_text("# Secret Keys\nPrivate info\n", encoding="utf-8")

    credentials_dir = root / "credentials"
    credentials_dir.mkdir(parents=True, exist_ok=True)
    (credentials_dir / "auth.md").write_text("# Auth credentials\n", encoding="utf-8")

    yield temp_dir

    if os.path.exists(temp_dir):
        shutil.rmtree(temp_dir, ignore_errors=True)


# =============================================================================
# 1. The Breadcrumb Context Test (Definition of Done Requirement)
# =============================================================================


def test_the_breadcrumb_context_test(tmp_path):
    """The Breadcrumb Context Test:

    Provide a sample ARCHITECTURE.md with nested:
      # Overview
      ## Database
      ### Caching Layer
    sections.
    Run the parser and assert that the extracted chunk for the caching layer
    contains the breadcrumb path:
      ARCHITECTURE.md > Overview > Database > Caching Layer
    """
    arch_content = (
        "# Overview\n"
        "DevOrbit architectural breakdown.\n\n"
        "## Database\n"
        "PostgreSQL 16 with pgvector extension.\n\n"
        "### Caching Layer\n"
        "Redis cluster for active session and rate limit management.\n"
    )
    repo_dir = tmp_path / "breadcrumb_repo"
    repo_dir.mkdir()
    (repo_dir / "ARCHITECTURE.md").write_text(arch_content, encoding="utf-8")

    chunks = extract_doc_chunks(repo_dir)

    assert len(chunks) == 3

    # Find the caching layer chunk
    cache_chunk = next(
        (c for c in chunks if "Caching Layer" in c.get("header_path", [])),
        None,
    )
    assert cache_chunk is not None
    assert cache_chunk["file_path"] == "ARCHITECTURE.md"
    assert cache_chunk["chunk_type"] == "doc"
    assert cache_chunk["doc_category"] == "architecture"
    assert cache_chunk["header_path"] == ["Overview", "Database", "Caching Layer"]
    assert (
        "Context: ARCHITECTURE.md > Overview > Database > Caching Layer"
        in cache_chunk["chunk_text"]
    )
    assert "Redis cluster for active session" in cache_chunk["chunk_text"]


# =============================================================================
# 2. Target File Discovery & Sensitive Path Exclusions
# =============================================================================


def test_find_doc_files_discovery_and_exclusion(temp_docs_repo):
    """Verify target doc discovery correctly includes markdown docs and excludes code,

    binary, and sensitive credentials/env files.
    """
    doc_files = find_doc_files(temp_docs_repo)
    resolved_root = Path(temp_docs_repo).resolve()
    rel_paths = [p.relative_to(resolved_root).as_posix() for p in doc_files]

    # Must include standard docs
    assert "README.md" in rel_paths
    assert "CONTRIBUTING.md" in rel_paths
    assert "ARCHITECTURE.md" in rel_paths
    assert "CHANGELOG.md" in rel_paths
    assert "SECURITY.md" in rel_paths

    # Must include guidelines & rules
    assert ".cursorrules" in rel_paths
    assert ".devorbit/rules.md" in rel_paths
    assert ".github/copilot-instructions.md" in rel_paths

    # Must include docs/ and documentation/
    assert "docs/setup/installation.md" in rel_paths
    assert "documentation/api/routes.md" in rel_paths

    # MUST NOT include code or binaries
    assert "src/main.py" not in rel_paths
    assert "package-lock.json" not in rel_paths
    assert "logo.png" not in rel_paths

    # MUST NOT include sensitive files or directories
    assert ".env" not in rel_paths
    assert ".env.example" not in rel_paths
    assert "secrets/keys.md" not in rel_paths
    assert "credentials/auth.md" not in rel_paths


def test_is_sensitive_doc_path():
    """Verify is_sensitive_doc_path flags env, keys, and credential directories."""
    assert is_sensitive_doc_path(Path(".env")) is True
    assert is_sensitive_doc_path(Path(".env.local")) is True
    assert is_sensitive_doc_path(Path(".env.example")) is True
    assert is_sensitive_doc_path(Path("config/.env.prod")) is True
    assert is_sensitive_doc_path(Path("secrets/private_docs.md")) is True
    assert is_sensitive_doc_path(Path("credentials/token.md")) is True
    assert is_sensitive_doc_path(Path(".ssh/id_rsa.pub")) is True
    assert is_sensitive_doc_path(Path("keys/server.key")) is True
    assert is_sensitive_doc_path(Path("certs/cert.pem")) is True

    # Safe documentation paths
    assert is_sensitive_doc_path(Path("README.md")) is False
    assert is_sensitive_doc_path(Path("docs/architecture.md")) is False
    assert is_sensitive_doc_path(Path(".devorbit/rules.md")) is False


# =============================================================================
# 3. Hierarchical Markdown Parsing & Code Fence Safety
# =============================================================================


def test_markdown_code_fence_safety():
    """Verify comments starting with # inside code blocks are NOT treated as headers."""
    content = (
        "# Setup Instructions\n"
        "Here is the python setup script:\n\n"
        "```python\n"
        "# This is a python comment, NOT a markdown header\n"
        "def configure_app():\n"
        "    ## Another nested comment\n"
        "    return True\n"
        "```\n\n"
        "## Next Steps\n"
        "Continue to deployment.\n"
    )
    sections = parse_markdown_sections(content)

    # Expected sections:
    # 1. Preamble (empty)
    # 2. ["Setup Instructions"] containing the code block with comments intact
    # 3. ["Setup Instructions", "Next Steps"]
    valid_sections = [s for s in sections if s[1].strip()]
    assert len(valid_sections) == 2

    sec1_headers, sec1_body, _, _ = valid_sections[0]
    assert sec1_headers == ["Setup Instructions"]
    assert "# This is a python comment" in sec1_body
    assert "## Another nested comment" in sec1_body

    sec2_headers, sec2_body, _, _ = valid_sections[1]
    assert sec2_headers == ["Setup Instructions", "Next Steps"]
    assert "Continue to deployment." in sec2_body


def test_markdown_header_hierarchy_popping():
    """Verify header stack pops correctly when encountering sibling or higher-level headers."""
    content = (
        "# Root\n"
        "Root body\n\n"
        "## Section A\n"
        "A body\n\n"
        "### Subsection A1\n"
        "A1 body\n\n"
        "## Section B\n"
        "B body\n\n"
        "# Another Root\n"
        "Another body\n"
    )
    sections = parse_markdown_sections(content)
    valid_sections = [s for s in sections if s[1].strip()]

    assert valid_sections[0][0] == ["Root"]
    assert valid_sections[1][0] == ["Root", "Section A"]
    assert valid_sections[2][0] == ["Root", "Section A", "Subsection A1"]
    # Section B should pop Section A and Subsection A1
    assert valid_sections[3][0] == ["Root", "Section B"]
    # Another Root should pop Root and Section B
    assert valid_sections[4][0] == ["Another Root"]


# =============================================================================
# 4. Oversized Section Chunking & Line Number Accuracy
# =============================================================================


def test_split_body_chunks_small():
    """Verify small body stays as a single chunk with accurate line range."""
    body = "First line\nSecond line\nThird line"
    chunks = split_body_chunks(body, start_line=10, max_chars=1000)
    assert len(chunks) == 1
    text, start, end = chunks[0]
    assert text == body
    assert start == 10
    assert end == 12


def test_split_body_chunks_large_paragraphs():
    """Verify oversized body gets partitioned by paragraph boundaries."""
    p1 = "Paragraph 1 line 1\nParagraph 1 line 2"  # ~38 chars
    p2 = "Paragraph 2 line 1\nParagraph 2 line 2"  # ~38 chars
    p3 = "Paragraph 3 line 1\nParagraph 3 line 2"  # ~38 chars
    body = f"{p1}\n\n{p2}\n\n{p3}"

    # Set max_chars low enough to force split
    chunks = split_body_chunks(body, start_line=1, max_chars=50)
    assert len(chunks) >= 2
    for text, start, end in chunks:
        assert text
        assert start <= end


def test_split_body_chunks_giant_single_paragraph():
    """Verify single paragraph exceeding max_chars splits by lines without crashing."""
    lines = [f"Line {i} with some long text to fill up character space." for i in range(20)]
    giant_para = "\n".join(lines)

    chunks = split_body_chunks(giant_para, start_line=100, max_chars=120)
    assert len(chunks) > 1
    total_reconstructed = " ".join(c[0] for c in chunks)
    assert "Line 0" in total_reconstructed
    assert "Line 19" in total_reconstructed


# =============================================================================
# 5. Edge Cases: Empty, Headerless, and Massive Changelogs
# =============================================================================


def test_headerless_markdown_file(tmp_path):
    """Verify markdown files without # headers fall back to paragraph chunking."""
    content = "This is a plain notes file.\nIt has no headers at all.\n\nSecond paragraph here."
    repo_dir = tmp_path / "plain_repo"
    repo_dir.mkdir()
    (repo_dir / "README.md").write_text(content, encoding="utf-8")

    chunks = extract_doc_chunks(repo_dir)
    assert len(chunks) == 1
    assert chunks[0]["header_path"] == []
    assert chunks[0]["chunk_type"] == "doc"
    assert "Context: README.md" in chunks[0]["chunk_text"]
    assert "This is a plain notes file." in chunks[0]["chunk_text"]


def test_empty_and_whitespace_markdown_file(tmp_path):
    """Verify empty or whitespace-only files are skipped gracefully."""
    repo_dir = tmp_path / "empty_repo"
    repo_dir.mkdir()
    (repo_dir / "README.md").write_text("", encoding="utf-8")
    (repo_dir / "CONTRIBUTING.md").write_text("   \n\n\t  \n", encoding="utf-8")

    chunks = extract_doc_chunks(repo_dir)
    assert len(chunks) == 0


def test_massive_changelog_capping(tmp_path):
    """Verify changelog files cap ingestion to top CHANGELOG_MAX_RELEASE_SECTIONS releases."""
    releases = [
        f"## [{i}.0.0] - 2026-0{i % 9 + 1}-01\nRelease {i} notes." for i in range(10, 0, -1)
    ]
    content = "# Changelog\n\nAll historical changes.\n\n" + "\n\n".join(releases)

    repo_dir = tmp_path / "changelog_repo"
    repo_dir.mkdir()
    (repo_dir / "CHANGELOG.md").write_text(content, encoding="utf-8")

    chunks = extract_doc_chunks(repo_dir)

    # Should have preamble plus top 3 releases ([10.0.0], [9.0.0], [8.0.0])
    assert len(chunks) <= 1 + CHANGELOG_MAX_RELEASE_SECTIONS

    # Oldest releases must be truncated
    extracted_text = " ".join(c["chunk_text"] for c in chunks)
    assert "[10.0.0]" in extracted_text
    assert "[9.0.0]" in extracted_text
    assert "[8.0.0]" in extracted_text
    assert "[1.0.0]" not in extracted_text


# =============================================================================
# 6. Category Classification
# =============================================================================


def test_classify_doc_category():
    """Verify documentation classification logic into categories."""

    assert classify_doc_category(Path(".cursorrules")) == "rules"
    assert classify_doc_category(Path(".devorbit/rules.md")) == "rules"
    assert classify_doc_category(Path(".github/copilot-instructions.md")) == "rules"
    assert classify_doc_category(Path("docs/coding-standards.md")) == "rules"

    assert classify_doc_category(Path("ARCHITECTURE.md")) == "architecture"
    assert classify_doc_category(Path("docs/system-design.md")) == "architecture"
    assert classify_doc_category(Path("docs/adr-001.md")) == "architecture"

    assert classify_doc_category(Path("CHANGELOG.md")) == "changelog"
    assert classify_doc_category(Path("docs/history.md")) == "changelog"
    assert classify_doc_category(Path("RELEASES.md")) == "changelog"

    assert classify_doc_category(Path("README.md")) == "setup"
    assert classify_doc_category(Path("CONTRIBUTING.md")) == "setup"
    assert classify_doc_category(Path("SECURITY.md")) == "setup"
    assert classify_doc_category(Path("docs/quickstart.md")) == "setup"

    assert classify_doc_category(Path("docs/api/endpoints.md")) == "general"
    assert classify_doc_category(Path("docs/tutorials/getting-data.md")) == "general"


# =============================================================================
# 7. Activity & Ingestion Integration Tests
# =============================================================================


@pytest.mark.asyncio
async def test_extract_and_embed_docs_activity(temp_docs_repo):
    """Verify extract_and_embed_docs parses docs and passes chunk_type='doc' to embedder."""
    repo_id = str(uuid.uuid4())
    commit_sha = "a1b2c3d4e5f67890"

    mock_summary = {
        "status": "success",
        "repo_id": repo_id,
        "repo_commit_sha": commit_sha,
        "chunks_received": 10,
        "chunks_embedded": 10,
        "embeddings_stored": 10,
        "batches_processed": 1,
    }

    with patch(
        "app.activities.ingestion.generate_and_store_embeddings",
        new_callable=AsyncMock,
        return_value=mock_summary,
    ) as mock_embed:
        result = await extract_and_embed_docs(
            repo_id=repo_id,
            commit_sha=commit_sha,
            clone_path=temp_docs_repo,
        )

        assert result["status"] == "success"
        assert result["docs_extracted"] > 0
        assert result["doc_files_indexed"] > 0
        assert mock_embed.await_count == 1

        # Check arguments passed to generate_and_store_embeddings
        _, kwargs = mock_embed.call_args
        passed_chunks = kwargs.get("chunks") or mock_embed.call_args[0][2]
        for c in passed_chunks:
            assert c["chunk_type"] == DOC_CHUNK_TYPE
            assert "Context:" in c["chunk_text"]


@pytest.mark.asyncio
async def test_extract_and_embed_docs_empty_repo(tmp_path):
    """Verify extract_and_embed_docs gracefully returns empty summary when no docs exist."""
    repo_id = str(uuid.uuid4())
    empty_dir = tmp_path / "empty_repo"
    empty_dir.mkdir()

    with patch(
        "app.activities.ingestion.generate_and_store_embeddings",
        new_callable=AsyncMock,
    ) as mock_embed:
        result = await extract_and_embed_docs(
            repo_id=repo_id,
            commit_sha="c0ffee",
            clone_path=empty_dir,
        )
        assert result["status"] == "success"
        assert result["docs_extracted"] == 0
        assert result["doc_files_indexed"] == 0
        assert result["embeddings_stored"] == 0
        mock_embed.assert_not_called()
