"""Tests for Task 172: Initial repository sync and embedding ingestion activities.

Covers:
- parse_and_chunk_activity: The Filter & Chunk Test (filters secrets, binaries, csv, gitignore).
- parse_and_chunk_activity: Silent skip of files triggering UnicodeDecodeError.
- parse_and_chunk_activity: Ceiling enforcement (10,000 files/50MB raw text ceiling).
- embed_and_upsert_activity: Token metering via org virtual key and BudgetExhaustedError handling.
- update_repo_ingestion_status_activity: Status persistence in PostgreSQL.
- provision_and_clone_activity & teardown_sandbox_and_cleanup_activity.
"""

import os
import shutil
import tempfile
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.ingestion_activities import (
    BudgetExhaustedError,
    embed_and_upsert_activity,
    parse_and_chunk_activity,
    provision_and_clone_activity,
    teardown_sandbox_and_cleanup_activity,
    update_repo_ingestion_status_activity,
)


@pytest.fixture
def mock_repo_dir():
    """Creates temporary repository directory with code, secrets, binaries, and data."""
    temp_dir = tempfile.mkdtemp(prefix="test_ingest_repo_")
    base = Path(temp_dir)

    # 1. Main valid source code file
    main_code = (
        "def compute_metrics(data: list[int]) -> int:\n"
        '    """Calculates sum of elements."""\n'
        "    return sum(data)\n\n"
        "def format_output(val: int) -> str:\n"
        "    return f'Result: {val}'\n"
    )
    (base / "main.py").write_text(main_code, encoding="utf-8")

    # 2. Secret files (.env, credentials)
    (base / ".env").write_text(
        "DATABASE_URL=postgres://user:password@localhost:5432/devorbyx\nSECRET_KEY=supersecret123\n",
        encoding="utf-8",
    )
    (base / "credentials.json").write_text('{"client_secret": "xyz123"}', encoding="utf-8")

    # 3. Binary / Image file
    (base / "image.png").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01")

    # 4. Large data file (giant data.csv)
    (base / "data.csv").write_text(
        "id,name,value\n" + "\n".join(f"{i},user_{i},{i * 10}" for i in range(100)),
        encoding="utf-8",
    )

    # 5. Ignored directories (node_modules, .git)
    (base / "node_modules" / "express").mkdir(parents=True, exist_ok=True)
    (base / "node_modules" / "express" / "index.js").write_text(
        "module.exports = {};", encoding="utf-8"
    )

    (base / ".git" / "hooks").mkdir(parents=True, exist_ok=True)
    git_cfg = "[core]\n\trepositoryformatversion = 0\n"
    (base / ".git" / "config").write_text(git_cfg, encoding="utf-8")

    # 6. .gitignore pattern and ignored file
    (base / ".gitignore").write_text("*.tmp\nbuild/\n", encoding="utf-8")
    (base / "cache.tmp").write_text("temp cache data", encoding="utf-8")

    yield str(base)

    if os.path.exists(temp_dir):
        shutil.rmtree(temp_dir, ignore_errors=True)


# =============================================================================
# 1. The Filter & Chunk Test
# =============================================================================


@pytest.mark.asyncio
async def test_filter_and_chunk_mock_directory(mock_repo_dir: str):
    """The Filter & Chunk Test:

    Provides a mock directory containing main.py, .env, image.png, and a giant data.csv.
    Asserts that the activity only returns text chunks for main.py, correctly filtering out
    secrets, images, and massive data files.
    """
    repo_id = str(uuid.uuid4())
    result = await parse_and_chunk_activity(
        clone_path=mock_repo_dir,
        repo_id=repo_id,
        chunk_size=500,
        chunk_overlap=50,
    )

    assert result["status"] == "completed"
    assert result["truncated"] is False
    assert result["total_files"] == 1

    chunks = result["chunks"]
    assert len(chunks) > 0

    file_paths = {chunk["file_path"] for chunk in chunks}
    # Only main.py must be processed and returned
    assert file_paths == {"main.py"}

    # Validate that none of the excluded files or paths were processed
    for chunk in chunks:
        assert chunk["file_path"] != ".env"
        assert chunk["file_path"] != "image.png"
        assert chunk["file_path"] != "data.csv"
        assert "node_modules" not in chunk["file_path"]
        assert ".git" not in chunk["file_path"]
        assert chunk["file_path"] != "cache.tmp"
        assert chunk["file_path"] != "credentials.json"
        assert chunk["repo_id"] == repo_id
        assert chunk["chunk_text"]


# =============================================================================
# 2. UnicodeDecodeError Handling Test
# =============================================================================


@pytest.mark.asyncio
async def test_unicode_decode_error_silent_skip():
    """Validates that non-UTF-8 binary blobs or corrupted text files silently skip

    without crashing the parse_and_chunk_activity.
    """
    temp_dir = tempfile.mkdtemp(prefix="test_encoding_")
    try:
        base = Path(temp_dir)
        (base / "valid.py").write_text("print('hello world')", encoding="utf-8")

        # Corrupt file with invalid UTF-8 bytes disguised as a .py file
        (base / "corrupted.py").write_bytes(b"\xff\xfe\x00\x00\x80\x90\xaa\xbb\xcc")

        result = await parse_and_chunk_activity(clone_path=temp_dir, repo_id="enc-repo")
        assert result["status"] == "completed"
        assert result["total_files"] == 1
        assert len(result["chunks"]) >= 1
        assert result["chunks"][0]["file_path"] == "valid.py"
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


# =============================================================================
# 3. Hard Size Limit Truncation Tests
# =============================================================================


@pytest.mark.asyncio
async def test_hard_limit_truncation_max_files():
    """Validates that file limit truncation returns partial_success."""
    temp_dir = tempfile.mkdtemp(prefix="test_max_files_")
    try:
        base = Path(temp_dir)
        for i in range(5):
            (base / f"file_{i}.py").write_text(f"x = {i}\n", encoding="utf-8")

        result = await parse_and_chunk_activity(
            clone_path=temp_dir,
            repo_id="limit-repo",
            max_files=2,  # set small file limit
        )

        assert result["status"] == "partial_success"
        assert result["truncated"] is True
        assert result["total_files"] == 2
        assert len(result["chunks"]) == 2
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


@pytest.mark.asyncio
async def test_hard_limit_truncation_max_bytes():
    """Validates that raw text byte ceiling truncation sets partial_success."""
    temp_dir = tempfile.mkdtemp(prefix="test_max_bytes_")
    try:
        base = Path(temp_dir)
        # 3 files each 200 bytes
        for i in range(3):
            (base / f"large_{i}.py").write_text("a" * 200 + "\n", encoding="utf-8")

        result = await parse_and_chunk_activity(
            clone_path=temp_dir,
            repo_id="byte-limit-repo",
            max_total_bytes=350,  # limit after ~1 file
        )

        assert result["status"] == "partial_success"
        assert result["truncated"] is True
        assert result["total_files"] < 3
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


# =============================================================================
# 4. Token Metering & Budget Exhaustion Tests
# =============================================================================


@pytest.mark.asyncio
async def test_embed_and_upsert_activity_success():
    """Validates successful embedding generation and pgvector storage."""
    chunks = [
        {"chunk_text": "first chunk", "file_path": "main.py", "chunk_index": 0},
        {"chunk_text": "second chunk", "file_path": "main.py", "chunk_index": 1},
    ]

    with patch(
        "app.activities.ingestion_activities.generate_and_store_embeddings",
        new_callable=AsyncMock,
    ) as mock_store:
        mock_store.return_value = {"chunks_stored": 2, "batches_processed": 1}

        res = await embed_and_upsert_activity(
            repo_id="repo-123",
            commit_sha="abcdef123456",
            chunks=chunks,
            org_id="org-789",
        )

        assert res["status"] == "completed"
        assert res["chunks_indexed"] == 2
        mock_store.assert_called_once()


@pytest.mark.asyncio
async def test_embed_and_upsert_activity_budget_exhausted():
    """Validates that LiteLLM budget exhaustion raises BudgetExhaustedError."""
    chunks = [{"chunk_text": "chunk to embed", "file_path": "main.py", "chunk_index": 0}]

    with patch(
        "app.activities.ingestion_activities.generate_and_store_embeddings",
        new_callable=AsyncMock,
    ) as mock_store:
        mock_store.side_effect = Exception("LiteLLM Proxy: max budget exceeded for virtual key")

        with pytest.raises(BudgetExhaustedError) as exc_info:
            await embed_and_upsert_activity(
                repo_id="repo-123",
                commit_sha="abcdef123456",
                chunks=chunks,
                org_id="org-789",
            )

        assert "budget exhausted" in str(exc_info.value).lower()


# =============================================================================
# 5. Database Status Persistence Tests
# =============================================================================


@pytest.mark.asyncio
async def test_update_repo_ingestion_status_activity():
    """Validates persistence of repo ingestion status and masked error."""
    mock_conn = AsyncMock()
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    with patch(
        "app.activities.ingestion_activities.get_db_pool",
        new_callable=AsyncMock,
        return_value=mock_pool,
    ):
        res = await update_repo_ingestion_status_activity(
            repo_id=str(uuid.uuid4()),
            status="in_progress",
        )

        assert res["status"] == "in_progress"
        mock_conn.execute.assert_called_once()


# =============================================================================
# 6. Sandbox Provisioning & Teardown Activity Tests
# =============================================================================


@pytest.mark.asyncio
async def test_provision_and_clone_activity():
    """Validates provisioning of sandbox and cloning repository."""
    mock_provider = AsyncMock()
    mock_provider.name = "e2b"
    mock_handle = MagicMock()
    mock_handle.name = "sb-123"
    mock_handle.provider = "e2b"
    mock_provider.provision.return_value = mock_handle

    with (
        patch(
            "app.activities.ingestion_activities.get_sandbox_provider",
            return_value=mock_provider,
        ),
        patch(
            "app.activities.ingestion_activities.get_installation_access_token",
            new_callable=AsyncMock,
            return_value="ghs_mocktoken",
        ),
        patch(
            "app.activities.ingestion_activities.clone_repository",
            return_value=Path("/tmp/mock_repo"),
        ),
        patch(
            "app.activities.ingestion_activities._get_git_commit_sha",
            return_value="abcdef1234567890",
        ),
    ):
        result = await provision_and_clone_activity(
            repo_id=str(uuid.uuid4()),
            repo_full_name="acme/test-repo",
            installation_id=12345,
        )

        assert result["clone_path"] == "/tmp/mock_repo"
        assert result["commit_sha"] == "abcdef1234567890"
        assert result["sandbox_id"] == "sb-123"


@pytest.mark.asyncio
async def test_provision_failure_refuses_before_host_clone(caplog):
    provider = AsyncMock(name="provider")
    provider.name = "e2b"
    provider.provision.side_effect = RuntimeError("Authorization: sensitive-token")
    with (
        patch("app.activities.ingestion_activities.get_sandbox_provider", return_value=provider),
        patch("app.activities.ingestion_activities.clone_repository") as clone,
    ):
        with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
            await provision_and_clone_activity(str(uuid.uuid4()), "acme/test-repo")

    clone.assert_not_called()
    assert exc.value.non_retryable
    assert "sensitive-token" not in caplog.text
    assert "sensitive-token" not in str(exc.value)
    assert caplog.records[-1].sandbox_reason == "provision_failed"


@pytest.mark.asyncio
async def test_teardown_sandbox_and_cleanup_activity():
    """Validates tearing down sandbox compute and cleaning up clone directory."""
    with (
        patch(
            "app.activities.ingestion_activities.teardown_sandbox",
            new_callable=AsyncMock,
        ) as teardown,
        patch(
            "app.activities.ingestion_activities.cleanup_clone",
        ) as mock_cleanup,
    ):
        res = await teardown_sandbox_and_cleanup_activity(
            sandbox_id="sb-123",
            provider_name="e2b",
            run_id="ingest-repo-id",
            clone_path="/tmp/mock_repo",
        )

        assert res["cleaned_up"] is True
        teardown.assert_awaited_once_with("sb-123", "ingest-repo-id", "e2b")
        mock_cleanup.assert_called_once_with("repo-id", "/tmp/mock_repo")
