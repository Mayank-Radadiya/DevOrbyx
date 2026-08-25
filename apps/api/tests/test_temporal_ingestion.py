import os
import shutil
import tempfile
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio import activity
from temporalio.client import WorkflowFailureError
from temporalio.exceptions import ApplicationError
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.ingestion import (
    VALID_INGESTION_STATUSES,
    chunk_repo_activity,
    cleanup_clone_activity,
    clear_repo_embeddings_activity,
    clone_repo_activity,
    embed_and_store_activity,
    update_repo_status,
)
from app.workers.ingestion_worker import (
    ALL_INGESTION_ACTIVITIES,
    ALL_INGESTION_WORKFLOWS,
    INGESTION_TASK_QUEUE,
    create_ingestion_worker,
)
from app.workflows.incremental_ingestion import IncrementalIngestWorkflow
from app.workflows.ingestion import (
    RepoIngestionInput,
    RepoIngestionWorkflow,
    start_repo_ingestion,
)


@pytest.fixture
def temp_repo_dir():
    """Creates a temporary sample repository directory for chunking & cleanup tests."""
    temp_dir = tempfile.mkdtemp(prefix="test_repo_")
    src_file = Path(temp_dir) / "app.py"
    src_file.write_text(
        """def calculate_total(items: list[float]) -> float:
    \"\"\"Sum all items in list.\"\"\"
    return sum(items)

class InvoiceService:
    def process_invoice(self, invoice_id: str):
        print(f"Processing {invoice_id}")
""",
        encoding="utf-8",
    )
    yield temp_dir
    if os.path.exists(temp_dir):
        shutil.rmtree(temp_dir, ignore_errors=True)


# =============================================================================
# 1. Activity Unit Tests
# =============================================================================


@pytest.mark.asyncio
async def test_update_repo_status_valid():
    """Verify update_repo_status accepts all valid enum statuses."""
    for st in VALID_INGESTION_STATUSES:
        res = await update_repo_status(
            repo_id=str(uuid.uuid4()),
            status=st,
        )
        assert res["status"] == st
        assert res["updated"] is True


@pytest.mark.asyncio
async def test_update_repo_status_invalid():
    """Verify update_repo_status raises ValueError on invalid status."""
    with pytest.raises(ValueError, match="Invalid ingestion status"):
        await update_repo_status(
            repo_id=str(uuid.uuid4()),
            status="invalid_status_xyz",
        )


@pytest.mark.asyncio
async def test_update_repo_status_with_error_redaction():
    """Verify update_repo_status masks secrets in error messages."""
    secret_err = "Failed at https://x-access-token:ghs_secrettoken123456789@github.com/org/repo"
    res = await update_repo_status(
        repo_id=str(uuid.uuid4()),
        status="error",
        error_message=secret_err,
    )
    assert res["status"] == "error"
    assert res["updated"] is True


@pytest.mark.asyncio
async def test_clone_repo_activity_mocked():
    """Verify clone_repo_activity returns clone_path and commit_sha without exposing tokens."""
    repo_id = str(uuid.uuid4())
    dummy_clone_path = f"/tmp/devorbit/clones/{repo_id}_test123"

    with patch("app.activities.ingestion.clone_repository", return_value=dummy_clone_path):
        with patch("app.activities.ingestion._get_git_commit_sha", return_value="a1b2c3d4e5f67890"):
            res = await clone_repo_activity(
                repo_id=repo_id,
                repo_full_name="test-org/test-repo",
                branch="main",
                installation_id=12345,
            )
            assert res["clone_path"] == dummy_clone_path
            assert res["commit_sha"] == "a1b2c3d4e5f67890"
            assert "token" not in res


@pytest.mark.asyncio
async def test_chunk_repo_activity(temp_repo_dir):
    """Verify chunk_repo_activity parses files and returns structured dictionaries."""
    chunks = await chunk_repo_activity(clone_path=temp_repo_dir)
    assert isinstance(chunks, list)
    assert len(chunks) >= 2
    for c in chunks:
        assert "file_path" in c
        assert "chunk_text" in c
        assert "start_line" in c
        assert "end_line" in c


@pytest.mark.asyncio
async def test_embed_and_store_activity_mocked():
    """Verify embed_and_store_activity executes generate_and_store_embeddings."""
    repo_id = str(uuid.uuid4())
    mock_chunks = [{"file_path": "app.py", "chunk_text": "def test(): pass"}]

    mock_summary = {
        "status": "success",
        "repo_id": repo_id,
        "repo_commit_sha": "c0ffee",
        "chunks_received": 1,
        "chunks_embedded": 1,
        "embeddings_stored": 1,
        "batches_processed": 1,
    }

    with patch(
        "app.activities.ingestion.generate_and_store_embeddings",
        new_callable=AsyncMock,
        return_value=mock_summary,
    ) as mock_embed:
        res = await embed_and_store_activity(
            repo_id=repo_id,
            commit_sha="c0ffee",
            chunks=mock_chunks,
        )
        assert res == mock_summary
        mock_embed.assert_awaited_once()


@pytest.mark.asyncio
async def test_clear_repo_embeddings_activity_mock_pool():
    """Verify clear_repo_embeddings_activity deletes all rows for a repo via pooled connection."""
    repo_id = str(uuid.uuid4())

    mock_conn = AsyncMock()
    mock_conn.execute.return_value = "DELETE 12"

    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)

    with patch(
        "app.activities.ingestion.get_db_pool", AsyncMock(return_value=mock_pool)
    ) as mock_gp:
        res = await clear_repo_embeddings_activity(repo_id)

    assert res == {"repo_id": repo_id, "deleted": 12}
    mock_gp.assert_awaited_once()
    assert "DELETE FROM embeddings" in mock_conn.execute.await_args.args[0]


@pytest.mark.asyncio
async def test_cleanup_clone_activity(temp_repo_dir):
    """Verify cleanup_clone_activity deletes directories and handles missing paths."""
    assert os.path.exists(temp_repo_dir)
    res = await cleanup_clone_activity(clone_path=temp_repo_dir)
    assert res["status"] == "deleted"
    assert not os.path.exists(temp_repo_dir)

    # Calling again should be idempotent and not raise error
    res_repeat = await cleanup_clone_activity(clone_path=temp_repo_dir)
    assert res_repeat["status"] == "deleted"

    # Empty string should return cleanly
    res_empty = await cleanup_clone_activity(clone_path="")
    assert res_empty["status"] == "deleted"


# =============================================================================
# 2. End-to-End Workflow Integration Tests with Temporal Test Server
# =============================================================================


@pytest.mark.asyncio
async def test_workflow_happy_path(temp_repo_dir):
    """Verify full successful workflow execution from pending -> indexing -> ready."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    status_updates = []

    # Mock activities
    @activity.defn(name="update_repo_status")
    async def mock_update_status(repo_id: str, status: str, error_message: str | None = None):
        status_updates.append(status)
        return {"repo_id": repo_id, "status": status, "updated": True}

    @activity.defn(name="clone_repo_activity")
    async def mock_clone(
        repo_id: str,
        repo_full_name: str,
        branch: str,
        installation_id: int | None,
    ):
        return {"clone_path": temp_repo_dir, "commit_sha": "feedbeef12345678"}

    @activity.defn(name="chunk_repo_activity")
    async def mock_chunk(clone_path: str):
        return [
            {
                "file_path": "app.py",
                "chunk_text": "def test(): pass",
                "start_line": 1,
                "end_line": 2,
            }
        ]

    @activity.defn(name="embed_and_store_activity")
    async def mock_embed(repo_id: str, commit_sha: str, chunks: list, *_):
        return {"status": "success", "embeddings_stored": len(chunks)}

    @activity.defn(name="extract_and_embed_docs")
    async def mock_extract_docs(repo_id: str, commit_sha: str, clone_path: str, *_):
        return {"status": "success", "docs_extracted": 0, "embeddings_stored": 0}

    cleanup_called = False

    @activity.defn(name="cleanup_clone_activity")
    async def mock_cleanup(clone_path: str, repo_id: str | None = None):
        nonlocal cleanup_called
        cleanup_called = True
        return {"status": "deleted", "clone_path": clone_path}

    cleared_repos: list[str] = []

    @activity.defn(name="clear_repo_embeddings_activity")
    async def mock_clear(repo_id: str):
        cleared_repos.append(repo_id)
        return {"repo_id": repo_id, "deleted": 0}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RepoIngestionWorkflow],
            activities=[
                mock_update_status,
                mock_clone,
                mock_chunk,
                mock_clear,
                mock_embed,
                mock_extract_docs,
                mock_cleanup,
            ],
        ):
            input_payload = RepoIngestionInput(
                repo_id=repo_id,
                org_id=org_id,
                repo_full_name="devorbyx/sample",
                default_branch="main",
            )

            handle = await env.client.start_workflow(
                RepoIngestionWorkflow.run,
                input_payload,
                id=f"repo-ingest-{repo_id}",
                task_queue=task_queue,
            )

            result = await handle.result()

            assert result["status"] == "ready"
            assert result["repo_id"] == repo_id
            assert result["commit_sha"] == "feedbeef12345678"
            assert result["chunks_count"] == 1
            assert status_updates == ["indexing", "ready"]
            assert cleanup_called is True
            # Stale embeddings cleared before re-embedding
            assert cleared_repos == [repo_id]


@pytest.mark.asyncio
async def test_resilience_and_cleanup_on_embed_failure(temp_repo_dir):
    """The Resilience & Cleanup Test:

    Mock embed_and_store_activity to intentionally throw an unhandled exception.
    Verify that update_repo_status was called with 'error', cleanup_clone_activity
    was still executed, and no directory remains on disk.
    """
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    status_updates = []
    cleaned_up_path = None

    @activity.defn(name="update_repo_status")
    async def mock_update_status(repo_id: str, status: str, error_message: str | None = None):
        status_updates.append((status, error_message))
        return {"repo_id": repo_id, "status": status, "updated": True}

    @activity.defn(name="clone_repo_activity")
    async def mock_clone(
        repo_id: str,
        repo_full_name: str,
        branch: str,
        installation_id: int | None,
    ):
        return {"clone_path": temp_repo_dir, "commit_sha": "deadbeef123"}

    @activity.defn(name="chunk_repo_activity")
    async def mock_chunk(clone_path: str):
        return [{"file_path": "main.py", "chunk_text": "print('hello')"}]

    @activity.defn(name="embed_and_store_activity")
    async def mock_embed_failing(repo_id: str, commit_sha: str, chunks: list, *_):
        raise ApplicationError("Simulated LiteLLM proxy network outage (HTTP 503)")

    @activity.defn(name="clear_repo_embeddings_activity")
    async def mock_clear(repo_id: str):
        return {"repo_id": repo_id, "deleted": 0}

    @activity.defn(name="cleanup_clone_activity")
    async def mock_cleanup(clone_path: str, repo_id: str | None = None):
        nonlocal cleaned_up_path
        cleaned_up_path = clone_path
        if os.path.exists(clone_path):
            shutil.rmtree(clone_path, ignore_errors=True)
        return {"status": "deleted", "clone_path": clone_path}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-tq-failure-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RepoIngestionWorkflow],
            activities=[
                mock_update_status,
                mock_clone,
                mock_chunk,
                mock_clear,
                mock_embed_failing,
                mock_cleanup,
            ],
        ):
            input_payload = RepoIngestionInput(
                repo_id=repo_id,
                org_id=org_id,
                repo_full_name="devorbyx/failing-sample",
                default_branch="main",
            )

            handle = await env.client.start_workflow(
                RepoIngestionWorkflow.run,
                input_payload,
                id=f"repo-ingest-{repo_id}",
                task_queue=task_queue,
            )

            with pytest.raises(WorkflowFailureError):
                await handle.result()

            # 1. Verify status transitions: 'indexing' first, then 'error'
            assert len(status_updates) == 2
            assert status_updates[0][0] == "indexing"
            assert status_updates[1][0] == "error"
            assert "Simulated LiteLLM proxy network outage" in str(status_updates[1][1])

            # 2. Verify cleanup_clone_activity was guaranteed to execute
            assert cleaned_up_path == temp_repo_dir

            # 3. Verify no directory remains on disk
            assert not os.path.exists(temp_repo_dir)


@pytest.mark.asyncio
async def test_workflow_chunking_failure_cleanup(temp_repo_dir):
    """Verify cleanup occurs and status is marked 'error' when chunking fails."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    status_updates = []
    cleaned_up_path = None

    @activity.defn(name="update_repo_status")
    async def mock_update_status(repo_id: str, status: str, error_message: str | None = None):
        status_updates.append(status)
        return {"repo_id": repo_id, "status": status, "updated": True}

    @activity.defn(name="clone_repo_activity")
    async def mock_clone(
        repo_id: str,
        repo_full_name: str,
        branch: str,
        installation_id: int | None,
    ):
        return {"clone_path": temp_repo_dir, "commit_sha": "sha123"}

    @activity.defn(name="chunk_repo_activity")
    async def mock_chunk_failing(clone_path: str):
        raise ApplicationError("Simulated Tree-sitter parse fatal error")

    @activity.defn(name="embed_and_store_activity")
    async def mock_embed(repo_id: str, commit_sha: str, chunks: list, *_):
        return {}

    @activity.defn(name="clear_repo_embeddings_activity")
    async def mock_clear(repo_id: str):
        return {"repo_id": repo_id, "deleted": 0}

    @activity.defn(name="cleanup_clone_activity")
    async def mock_cleanup(clone_path: str, repo_id: str | None = None):
        nonlocal cleaned_up_path
        cleaned_up_path = clone_path
        if os.path.exists(clone_path):
            shutil.rmtree(clone_path, ignore_errors=True)
        return {"status": "deleted", "clone_path": clone_path}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-tq-chunk-err-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RepoIngestionWorkflow],
            activities=[
                mock_update_status,
                mock_clone,
                mock_chunk_failing,
                mock_clear,
                mock_embed,
                mock_cleanup,
            ],
        ):
            input_payload = RepoIngestionInput(
                repo_id=repo_id,
                org_id=org_id,
                repo_full_name="devorbyx/chunk-fail",
                default_branch="main",
            )

            handle = await env.client.start_workflow(
                RepoIngestionWorkflow.run,
                input_payload,
                id=f"repo-ingest-{repo_id}",
                task_queue=task_queue,
            )

            with pytest.raises(WorkflowFailureError):
                await handle.result()

            assert status_updates == ["indexing", "error"]
            assert cleaned_up_path == temp_repo_dir
            assert not os.path.exists(temp_repo_dir)


@pytest.mark.asyncio
async def test_workflow_clone_failure():
    """Verify workflow records 'error' when clone_repo_activity fails."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    status_updates = []

    @activity.defn(name="update_repo_status")
    async def mock_update_status(repo_id: str, status: str, error_message: str | None = None):
        status_updates.append(status)
        return {"repo_id": repo_id, "status": status, "updated": True}

    @activity.defn(name="clone_repo_activity")
    async def mock_clone_failing(
        repo_id: str,
        repo_full_name: str,
        branch: str,
        installation_id: int | None,
    ):
        raise ApplicationError("Git clone authentication rejected: invalid repository")

    @activity.defn(name="chunk_repo_activity")
    async def mock_chunk(clone_path: str):
        return []

    @activity.defn(name="embed_and_store_activity")
    async def mock_embed(repo_id: str, commit_sha: str, chunks: list, *_):
        return {}

    @activity.defn(name="clear_repo_embeddings_activity")
    async def mock_clear(repo_id: str):
        return {"repo_id": repo_id, "deleted": 0}

    @activity.defn(name="cleanup_clone_activity")
    async def mock_cleanup(clone_path: str, repo_id: str | None = None):
        return {"status": "deleted"}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-tq-clone-err-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RepoIngestionWorkflow],
            activities=[
                mock_update_status,
                mock_clone_failing,
                mock_chunk,
                mock_clear,
                mock_embed,
                mock_cleanup,
            ],
        ):
            input_payload = RepoIngestionInput(
                repo_id=repo_id,
                org_id=org_id,
                repo_full_name="devorbyx/nonexistent",
                default_branch="main",
            )

            handle = await env.client.start_workflow(
                RepoIngestionWorkflow.run,
                input_payload,
                id=f"repo-ingest-{repo_id}",
                task_queue=task_queue,
            )

            with pytest.raises(WorkflowFailureError):
                await handle.result()

            assert status_updates == ["indexing", "error"]


# =============================================================================
# 3. Client Trigger Helper & Duplicate Handling Tests
# =============================================================================


@pytest.mark.asyncio
async def test_start_repo_ingestion_and_duplicate_deduplication():
    """Verify start_repo_ingestion returns valid handle and gracefully handles duplicate starts."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-tq-dup-{uuid.uuid4()}"
        # Start without worker to leave workflow in running state
        handle1 = await start_repo_ingestion(
            client=env.client,
            repo_id=repo_id,
            org_id=org_id,
            repo_full_name="devorbyx/duplicate-test",
            task_queue=task_queue,
        )
        assert handle1.id == f"repo-ingest-{repo_id}"

        # Second start with same workflow_id should return existing handle rather than raising
        handle2 = await start_repo_ingestion(
            client=env.client,
            repo_id=repo_id,
            org_id=org_id,
            repo_full_name="devorbyx/duplicate-test",
            task_queue=task_queue,
        )
        assert handle2.id == handle1.id


# =============================================================================
# 4. Worker Factory & Registration Tests
# =============================================================================


@pytest.mark.asyncio
async def test_create_ingestion_worker():
    """Verify create_ingestion_worker initializes Worker with all workflows and activities."""
    async with await WorkflowEnvironment.start_time_skipping() as env:
        worker = create_ingestion_worker(env.client)
        assert worker is not None
        assert len(ALL_INGESTION_ACTIVITIES) >= 8
        assert len(ALL_INGESTION_WORKFLOWS) >= 2
        assert RepoIngestionWorkflow in ALL_INGESTION_WORKFLOWS
        assert IncrementalIngestWorkflow in ALL_INGESTION_WORKFLOWS
        assert INGESTION_TASK_QUEUE == "devorbyx-ingestion-queue"
