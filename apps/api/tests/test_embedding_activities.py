"""Tests for RAG Embedding Activities (Epic 25, Task 136).

Covers:
- fetch_and_filter_activity: filtering binaries, build dirs, .gitignore, secrets
- chunk_codebase_activity: language-aware chunking and overlap
- embed_and_upsert_activity: OpenAI embeddings batching, pgvector insertions
- delete_code_embeddings_for_files_activity: deletion of modified/removed file chunks
- clear_repo_code_embeddings_activity: clearing repo embeddings on full re-index
"""

import os
import shutil
import tempfile
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.activities.embedding_activities import (
    DELETE_CODE_EMBEDDINGS_SQL,
    _contains_leaked_secret,
    _is_secret_file,
    _split_text_into_chunks,
    chunk_codebase_activity,
    cleanup_clone_directory_activity,
    clear_repo_code_embeddings_activity,
    delete_code_embeddings_for_files_activity,
    embed_and_upsert_activity,
    fetch_and_filter_activity,
)


@pytest.fixture
def sample_repo_dir():
    """Creates a temporary repository directory with code, build dirs, secrets, and binaries."""
    temp_dir = tempfile.mkdtemp(prefix="test_rag_repo_")
    base = Path(temp_dir)

    # 1. Clean code files
    (base / "src").mkdir(parents=True, exist_ok=True)
    (base / "src" / "index.ts").write_text(
        "export function greet(name: string): string {\n    return `Hello, ${name}!`;\n}\n",
        encoding="utf-8",
    )
    math_content = (
        "def add(a: int, b: int) -> int:\n"
        "    return a + b\n\n"
        "def multiply(a: int, b: int) -> int:\n"
        "    return a * b\n"
    )
    (base / "src" / "math.py").write_text(math_content, encoding="utf-8")

    # 2. Ignored build dirs & node_modules
    (base / "node_modules" / "pkg").mkdir(parents=True, exist_ok=True)
    (base / "node_modules" / "pkg" / "index.js").write_text(
        "module.exports = {};", encoding="utf-8"
    )
    (base / "dist").mkdir(parents=True, exist_ok=True)
    (base / "dist" / "bundle.js").write_text("console.log('dist');", encoding="utf-8")
    (base / ".turbo").mkdir(parents=True, exist_ok=True)
    (base / ".turbo" / "cache.json").write_text("{}", encoding="utf-8")

    # 3. Secret files (Strict Exclusion)
    (base / ".env").write_text(
        "DATABASE_URL=postgres://root:pass@localhost/db\nAPI_KEY=secret", encoding="utf-8"
    )
    (base / ".env.local").write_text("STRIPE_KEY=sk_test_123", encoding="utf-8")
    (base / "secrets.json").write_text('{"apiKey": "supersecret"}', encoding="utf-8")
    (base / "id_rsa").write_text("-----BEGIN RSA PRIVATE KEY-----\nMIIEow...", encoding="utf-8")
    (base / "server.key").write_text("PRIVATE KEY DATA", encoding="utf-8")

    # 4. Binary / Media files
    (base / "logo.png").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
    (base / "binary.wasm").write_bytes(b"\x00asm\x01\x00\x00\x00")

    # 5. .gitignore
    (base / ".gitignore").write_text("*.tmp\nignored_folder/\n", encoding="utf-8")
    (base / "test.tmp").write_text("temp data", encoding="utf-8")
    (base / "ignored_folder").mkdir(parents=True, exist_ok=True)
    (base / "ignored_folder" / "file.txt").write_text("ignored", encoding="utf-8")

    # 6. File with leaked live AWS key in content
    (base / "leaked.ts").write_text(
        'export const aws = { key: "AKIAIOSFODNN7EXAMPLE" };\n',
        encoding="utf-8",
    )

    yield temp_dir
    if os.path.exists(temp_dir):
        shutil.rmtree(temp_dir, ignore_errors=True)


# =============================================================================
# 1. Helper Unit Tests
# =============================================================================


def test_is_secret_file():
    """Validates strict blocklist identification for secret files."""
    assert _is_secret_file(".env") is True
    assert _is_secret_file(".env.local") is True
    assert _is_secret_file(".env.production") is True
    assert _is_secret_file("secrets.json") is True
    assert _is_secret_file("secrets.yaml") is True
    assert _is_secret_file("id_rsa") is True
    assert _is_secret_file("id_ed25519") is True
    assert _is_secret_file("cert.pem") is True
    assert _is_secret_file("server.key") is True
    assert _is_secret_file("client_secret_1234.json") is True

    assert _is_secret_file("src/utils.ts") is False
    assert _is_secret_file("app/main.py") is False
    assert _is_secret_file("README.md") is False


def test_contains_leaked_secret():
    """Validates regex detection of leaked credentials in text content."""
    assert _contains_leaked_secret('const token = "ghp_123456789012345678901234567890123456";')
    assert _contains_leaked_secret('AWS_KEY = "AKIA1234567890123456"')
    assert _contains_leaked_secret('const key = "sk_live_123456789012345678901234";')
    assert _contains_leaked_secret("-----BEGIN RSA PRIVATE KEY-----\nMIIE...")
    assert not _contains_leaked_secret("export function calculate(price: number) { return price; }")


def test_split_text_into_chunks():
    """Validates language-aware chunking with overlap."""
    code = """
export function firstFunction() {
    console.log("first");
}

export function secondFunction() {
    console.log("second");
}

export function thirdFunction() {
    console.log("third");
}
"""
    chunks = _split_text_into_chunks(code, max_chunk_chars=100, overlap_chars=20)
    assert len(chunks) >= 2
    for chunk in chunks:
        assert len(chunk) <= 150


# =============================================================================
# 2. Activity 1: fetch_and_filter_activity Tests
# =============================================================================


@pytest.mark.asyncio
async def test_fetch_and_filter_activity_excludes_secrets_and_binaries(sample_repo_dir):
    """Verifies fetch_and_filter_activity excludes .env, secrets, binaries, and build dirs."""
    repo_id = str(uuid.uuid4())

    with patch(
        "app.activities.embedding_activities.clone_repository", return_value=sample_repo_dir
    ):
        result = await fetch_and_filter_activity(
            repo_id=repo_id,
            repo_full_name="acme/test-repo",
            branch="main",
        )

        eligible = result["eligible_files"]

        # Eligible clean source files MUST be present
        assert "src/index.ts" in eligible
        assert "src/math.py" in eligible

        # Strict Secret Exclusion
        assert ".env" not in eligible
        assert ".env.local" not in eligible
        assert "secrets.json" not in eligible
        assert "id_rsa" not in eligible
        assert "server.key" not in eligible
        assert "leaked.ts" not in eligible

        # Build dirs & node_modules
        assert not any("node_modules" in f for f in eligible)
        assert not any("dist" in f for f in eligible)
        assert not any(".turbo" in f for f in eligible)

        # Binaries & images
        assert "logo.png" not in eligible
        assert "binary.wasm" not in eligible

        # .gitignore matches
        assert "test.tmp" not in eligible
        assert "ignored_folder/file.txt" not in eligible

        assert result["skipped_secrets"] >= 5


# =============================================================================
# 3. Activity 2: chunk_codebase_activity Tests
# =============================================================================


@pytest.mark.asyncio
async def test_chunk_codebase_activity(sample_repo_dir):
    """Verifies chunk_codebase_activity chunks eligible files."""
    eligible_files = ["src/index.ts", "src/math.py"]

    chunks = await chunk_codebase_activity(
        clone_path=sample_repo_dir,
        eligible_files=eligible_files,
    )

    assert len(chunks) >= 2
    paths = [c["file_path"] for c in chunks]
    assert "src/index.ts" in paths
    assert "src/math.py" in paths

    for c in chunks:
        assert "chunk_index" in c
        assert "content" in c
        assert len(c["content"]) > 0


# =============================================================================
# 4. Activity 3: embed_and_upsert_activity Tests
# =============================================================================


@pytest.mark.asyncio
async def test_embed_and_upsert_activity():
    """Verifies embed_and_upsert_activity calls embeddings API and persists rows."""
    repo_id = str(uuid.uuid4())
    commit_sha = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2"

    chunks = [
        {"file_path": "src/index.ts", "chunk_index": 0, "content": "export const x = 1;"},
        {"file_path": "src/index.ts", "chunk_index": 1, "content": "export const y = 2;"},
        {"file_path": "src/utils.ts", "chunk_index": 0, "content": "export const z = 3;"},
    ]

    mock_vectors = [[0.01] * 1536, [0.02] * 1536, [0.03] * 1536]

    mock_conn = AsyncMock()
    mock_conn.executemany = AsyncMock()

    class MockTransactionContext:
        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

    mock_conn.transaction = MagicMock(return_value=MockTransactionContext())

    class MockAcquireContext:
        async def __aenter__(self):
            return mock_conn

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

    class MockPool:
        def acquire(self):
            return MockAcquireContext()

    with patch(
        "app.activities.embedding_activities.call_litellm_embeddings",
        AsyncMock(return_value=mock_vectors),
    ):
        with patch(
            "app.activities.embedding_activities.get_db_pool",
            AsyncMock(return_value=MockPool()),
        ):
            result = await embed_and_upsert_activity(
                repo_id=repo_id,
                commit_sha=commit_sha,
                chunks=chunks,
            )

            assert result["status"] == "success"
            assert result["repo_id"] == repo_id
            assert result["commit_sha"] == commit_sha
            assert result["chunks_indexed"] == 3
            assert result["batches_processed"] == 1

            mock_conn.executemany.assert_awaited_once()
            call_args = mock_conn.executemany.call_args[0]
            records = call_args[1]
            assert len(records) == 3
            assert records[0][2] == "src/index.ts"
            assert records[0][3] == 0
            assert records[0][4] == "export const x = 1;"
            assert records[0][6] == commit_sha


# =============================================================================
# 5. Activity 4 & 5: Deletion and Clear Activities
# =============================================================================


@pytest.mark.asyncio
async def test_delete_code_embeddings_for_files_activity():
    """Verifies delete_code_embeddings_for_files_activity deletes modified/removed file chunks."""
    repo_id = str(uuid.uuid4())
    file_paths = ["src/math.ts", "src/utils.ts"]

    mock_conn = AsyncMock()
    mock_conn.execute.return_value = "DELETE 4"

    class MockAcquireContext:
        async def __aenter__(self):
            return mock_conn

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

    class MockPool:
        def acquire(self):
            return MockAcquireContext()

    with patch(
        "app.activities.embedding_activities.get_db_pool",
        AsyncMock(return_value=MockPool()),
    ):
        res = await delete_code_embeddings_for_files_activity(
            repo_id=repo_id,
            file_paths=file_paths,
        )

        assert res["repo_id"] == repo_id
        assert res["requested"] == 2
        assert res["deleted"] == 4

        mock_conn.execute.assert_awaited_once()
        call_args = mock_conn.execute.call_args[0]
        assert call_args[0] == DELETE_CODE_EMBEDDINGS_SQL
        assert str(call_args[1]) == str(uuid.UUID(repo_id))
        assert call_args[2] == ["src/math.ts", "src/utils.ts"]


@pytest.mark.asyncio
async def test_clear_repo_code_embeddings_activity():
    """Verifies clear_repo_code_embeddings_activity deletes all chunks for repo."""
    repo_id = str(uuid.uuid4())

    mock_conn = AsyncMock()
    mock_conn.execute.return_value = "DELETE 15"

    class MockAcquireContext:
        async def __aenter__(self):
            return mock_conn

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

    class MockPool:
        def acquire(self):
            return MockAcquireContext()

    with patch(
        "app.activities.embedding_activities.get_db_pool",
        AsyncMock(return_value=MockPool()),
    ):
        res = await clear_repo_code_embeddings_activity(repo_id=repo_id)

        assert res["repo_id"] == repo_id
        assert res["deleted"] == 15


@pytest.mark.asyncio
async def test_cleanup_clone_directory_activity():
    """Verifies cleanup_clone_directory_activity invokes cleanup_clone."""
    with patch("app.activities.embedding_activities.cleanup_clone") as mock_cleanup:
        res = await cleanup_clone_directory_activity("/tmp/devorbit/clones/test")
        assert res["cleaned"] is True
        mock_cleanup.assert_called_once_with("/tmp/devorbit/clones/test")
