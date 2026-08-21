import os
import shutil
import tempfile
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from temporalio import activity
from temporalio.client import WorkflowFailureError
from temporalio.exceptions import ApplicationError
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.incremental import (
    DELETE_FILE_EMBEDDINGS_SQL,
    FILE_API_MAX_FILES,
    delete_file_embeddings_activity,
    fetch_specific_files_activity,
)
from app.workflows.incremental_ingestion import (
    IncrementalIngestInput,
    IncrementalIngestWorkflow,
    start_incremental_ingestion,
)


@pytest.fixture
def temp_repo_dir():
    """Creates a temporary sample repository directory for chunking & cleanup tests."""
    temp_dir = tempfile.mkdtemp(prefix="test_inc_repo_")
    src_file = Path(temp_dir) / "utils.ts"
    src_file.write_text(
        """export function formatCurrency(amount: number): string {
    return `$${amount.toFixed(2)}`;
}
""",
        encoding="utf-8",
    )
    yield temp_dir
    if os.path.exists(temp_dir):
        shutil.rmtree(temp_dir, ignore_errors=True)


# =============================================================================
# 1. Activity Unit Tests: delete_file_embeddings_activity
# =============================================================================


@pytest.mark.asyncio
async def test_delete_file_embeddings_activity_empty_paths():
    """Verify delete_file_embeddings_activity returns 0 deleted when no paths provided."""
    repo_id = str(uuid.uuid4())
    res = await delete_file_embeddings_activity(repo_id=repo_id, file_paths=[])
    assert res["repo_id"] == repo_id
    assert res["requested"] == 0
    assert res["deleted"] == 0


@pytest.mark.asyncio
async def test_delete_file_embeddings_activity_mocked_db():
    """Verify delete_file_embeddings_activity executes SQL and returns deleted count."""
    repo_id = str(uuid.uuid4())

    file_paths = ["src/utils.ts", "src/auth.ts", "src/utils.ts", "  "]

    mock_conn = AsyncMock()
    mock_conn.execute.return_value = "DELETE 5"

    class MockAcquireContext:
        async def __aenter__(self):
            return mock_conn

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

    class MockPool:
        def acquire(self):
            return MockAcquireContext()

    with patch("app.activities.incremental.get_db_pool", AsyncMock(return_value=MockPool())):
        res = await delete_file_embeddings_activity(
            repo_id=repo_id,
            file_paths=file_paths,
        )
        assert res["repo_id"] == repo_id
        assert res["requested"] == 2  # Deduplicated and stripped
        assert res["deleted"] == 5

        # Verify SQL execution parameters
        mock_conn.execute.assert_awaited_once()
        call_args = mock_conn.execute.call_args[0]
        assert call_args[0] == DELETE_FILE_EMBEDDINGS_SQL
        assert str(call_args[1]) == str(uuid.UUID(repo_id))
        assert call_args[2] == ["src/auth.ts", "src/utils.ts"]


# =============================================================================
# 2. Activity Unit Tests: fetch_specific_files_activity
# =============================================================================


@pytest.mark.asyncio
async def test_fetch_specific_files_activity_empty_raises():
    """Verify fetch_specific_files_activity raises ValueError on empty paths."""
    with pytest.raises(ValueError, match="requires at least one file path"):
        await fetch_specific_files_activity(
            repo_id=str(uuid.uuid4()),
            repo_full_name="devorbyx/sample",
            file_paths=[],
        )


@pytest.mark.asyncio
async def test_fetch_specific_files_activity_contents_api(temp_repo_dir):
    """Verify fetch_specific_files_activity fetches files via raw contents API."""
    repo_id = str(uuid.uuid4())
    file_paths = ["src/utils.ts", "docs/guide.md"]

    class MockResponse:
        def __init__(self, status_code: int, content: bytes):
            self.status_code = status_code
            self.content = content

        def raise_for_status(self):
            if self.status_code >= 400 and self.status_code != 404:
                raise Exception(f"HTTP Error {self.status_code}")

    async def mock_get(url, params=None):
        if "utils.ts" in url:
            return MockResponse(200, b"export const helper = true;")
        elif "guide.md" in url:
            return MockResponse(404, b"Not Found")
        return MockResponse(200, b"")

    mock_client = AsyncMock()
    mock_client.get = AsyncMock(side_effect=mock_get)
    mock_client.__aenter__.return_value = mock_client
    mock_client.__aexit__.return_value = None

    with patch("httpx.AsyncClient", return_value=mock_client):
        with patch("app.activities.incremental.settings.CLONE_BASE_DIR", temp_repo_dir):
            res = await fetch_specific_files_activity(
                repo_id=repo_id,
                repo_full_name="devorbyx/sample",
                branch="main",
                file_paths=file_paths,
            )

            assert res["method"] == "contents_api"
            assert res["files_requested"] == 2
            assert res["files_fetched"] == ["src/utils.ts"]
            assert res["files_missing"] == ["docs/guide.md"]

            fetched_file = Path(res["path"]) / "src" / "utils.ts"
            assert fetched_file.exists()
            assert fetched_file.read_text(encoding="utf-8") == "export const helper = true;"

            # Cleanup created dir
            shutil.rmtree(res["path"], ignore_errors=True)


@pytest.mark.asyncio
async def test_fetch_specific_files_activity_large_push_fallback():
    """Verify fetch_specific_files_activity falls back to shallow clone on large push."""
    repo_id = str(uuid.uuid4())
    many_files = [f"file_{i}.ts" for i in range(FILE_API_MAX_FILES + 5)]
    dummy_clone_path = f"/tmp/clones/{repo_id}_shallow"

    with patch(
        "app.activities.incremental.clone_repository", return_value=dummy_clone_path
    ) as mock_clone:
        res = await fetch_specific_files_activity(
            repo_id=repo_id,
            repo_full_name="devorbyx/large-repo",
            branch="main",
            installation_id=9876,
            file_paths=many_files,
        )

        assert res["method"] == "shallow_clone"
        assert res["path"] == dummy_clone_path
        assert res["files_requested"] == len(many_files)
        mock_clone.assert_called_once()


# =============================================================================
# 3. End-to-End Workflow Integration Tests (IncrementalIngestWorkflow)
# =============================================================================


@pytest.mark.asyncio
async def test_the_update_and_prune_test(temp_repo_dir):
    """The Update & Prune Test:

    Seed the database with embeddings for utils.ts and auth.ts.
    Run the workflow with modified_files: ["utils.ts"] and removed_files: ["auth.ts"].
    Assert that auth.ts and old utils.ts embeddings are pruned, and utils.ts is re-indexed.
    """
    repo_id = str(uuid.uuid4())
    commit_sha = "abc1234567890def"
    deleted_paths: list[str] = []
    fetched_paths: list[str] = []
    embedded_chunks: list[dict] = []
    cleanup_called = False

    @activity.defn(name="delete_file_embeddings_activity")
    async def mock_delete_embeddings(r_id: str, file_paths: list[str]):
        nonlocal deleted_paths
        deleted_paths = file_paths
        return {"repo_id": r_id, "requested": len(file_paths), "deleted": len(file_paths)}

    @activity.defn(name="fetch_specific_files_activity")
    async def mock_fetch_files(
        r_id: str,
        repo_full_name: str,
        branch: str,
        installation_id: int | None,
        file_paths: list[str] | None,
    ):
        nonlocal fetched_paths
        fetched_paths = file_paths or []
        return {
            "path": temp_repo_dir,
            "method": "contents_api",
            "files_requested": len(fetched_paths),
            "files_fetched": fetched_paths,
            "files_missing": [],
        }

    @activity.defn(name="chunk_repo_activity")
    async def mock_chunk_repo(clone_path: str):
        return [
            {
                "file_path": "utils.ts",
                "chunk_text": "export function formatCurrency() {}",
                "start_line": 1,
                "end_line": 3,
            }
        ]

    @activity.defn(name="embed_and_store_activity")
    async def mock_embed_store(r_id: str, c_sha: str, chunks: list):
        nonlocal embedded_chunks
        embedded_chunks = chunks
        return {
            "status": "success",
            "repo_id": r_id,
            "repo_commit_sha": c_sha,
            "embeddings_stored": len(chunks),
        }

    @activity.defn(name="extract_and_embed_docs")
    async def mock_extract_docs(r_id: str, c_sha: str, clone_path: str):
        return {"status": "success", "docs_extracted": 0, "embeddings_stored": 0}

    @activity.defn(name="cleanup_clone_activity")
    async def mock_cleanup(clone_path: str, r_id: str | None = None):
        nonlocal cleanup_called
        cleanup_called = True
        return {"status": "deleted", "clone_path": clone_path}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-inc-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[IncrementalIngestWorkflow],
            activities=[
                mock_delete_embeddings,
                mock_fetch_files,
                mock_chunk_repo,
                mock_embed_store,
                mock_extract_docs,
                mock_cleanup,
            ],
        ):
            input_payload = IncrementalIngestInput(
                repo_id=repo_id,
                repo_full_name="devorbyx/prune-test",
                commit_sha=commit_sha,
                branch="main",
                added_files=[],
                modified_files=["utils.ts"],
                removed_files=["auth.ts"],
            )

            handle = await env.client.start_workflow(
                IncrementalIngestWorkflow.run,
                input_payload,
                id=f"repo-incremental-{repo_id}-{commit_sha}",
                task_queue=task_queue,
            )

            result = await handle.result()

            assert result["status"] == "completed"
            assert result["repo_id"] == repo_id
            assert result["commit_sha"] == commit_sha
            assert result["chunks_count"] == 1

            # 1. Verify delete_file_embeddings_activity was called for BOTH auth.ts and utils.ts
            assert sorted(deleted_paths) == ["auth.ts", "utils.ts"]

            # 2. Verify fetch_specific_files_activity was called only for modified file utils.ts
            assert fetched_paths == ["utils.ts"]

            # 3. Verify embed_and_store_activity persisted new chunks
            assert len(embedded_chunks) == 1
            assert embedded_chunks[0]["file_path"] == "utils.ts"

            # 4. Verify cleanup_clone_activity was called
            assert cleanup_called is True


@pytest.mark.asyncio
async def test_workflow_deletion_only_push():
    """Verify workflow with only removed_files deletes embeddings and exits without fetching."""
    repo_id = str(uuid.uuid4())
    commit_sha = "del987654321"
    deleted_paths: list[str] = []
    fetch_called = False

    @activity.defn(name="delete_file_embeddings_activity")
    async def mock_delete_embeddings(r_id: str, file_paths: list[str]):
        nonlocal deleted_paths
        deleted_paths = file_paths
        return {"repo_id": r_id, "requested": len(file_paths), "deleted": 2}

    @activity.defn(name="fetch_specific_files_activity")
    async def mock_fetch_files(
        r_id: str,
        repo_full_name: str,
        branch: str,
        installation_id: int | None,
        file_paths: list[str] | None,
    ):
        nonlocal fetch_called
        fetch_called = True
        return {"path": "/tmp", "files_fetched": []}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-inc-del-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[IncrementalIngestWorkflow],
            activities=[mock_delete_embeddings, mock_fetch_files],
        ):
            input_payload = IncrementalIngestInput(
                repo_id=repo_id,
                repo_full_name="devorbyx/deletion-only",
                commit_sha=commit_sha,
                branch="main",
                added_files=[],
                modified_files=[],
                removed_files=["deprecated_service.ts", "legacy.ts"],
            )

            handle = await env.client.start_workflow(
                IncrementalIngestWorkflow.run,
                input_payload,
                id=f"repo-incremental-{repo_id}-{commit_sha}",
                task_queue=task_queue,
            )

            result = await handle.result()

            assert result["status"] == "completed"
            assert result["repo_id"] == repo_id
            assert result["deleted_count"] == 2
            assert result["chunks_count"] == 0
            assert sorted(deleted_paths) == ["deprecated_service.ts", "legacy.ts"]
            assert fetch_called is False


@pytest.mark.asyncio
async def test_workflow_non_code_files_modified(temp_repo_dir):
    """Verify non-code files (e.g. .md only) proceed cleanly, chunk 0 items, and skip embedding."""
    repo_id = str(uuid.uuid4())
    commit_sha = "doc12345"
    embed_called = False
    cleanup_called = False

    @activity.defn(name="delete_file_embeddings_activity")
    async def mock_delete_embeddings(r_id: str, file_paths: list[str]):
        return {"repo_id": r_id, "deleted": 0}

    @activity.defn(name="fetch_specific_files_activity")
    async def mock_fetch_files(
        r_id: str,
        repo_full_name: str,
        branch: str,
        installation_id: int | None,
        file_paths: list[str] | None,
    ):
        return {
            "path": temp_repo_dir,
            "method": "contents_api",
            "files_requested": 1,
            "files_fetched": ["README.md"],
            "files_missing": [],
        }

    @activity.defn(name="chunk_repo_activity")
    async def mock_chunk_repo(clone_path: str):
        # Non-code files yield 0 Tree-sitter code chunks
        return []

    @activity.defn(name="embed_and_store_activity")
    async def mock_embed_store(r_id: str, c_sha: str, chunks: list):
        nonlocal embed_called
        embed_called = True
        return {}

    @activity.defn(name="extract_and_embed_docs")
    async def mock_extract_docs(r_id: str, c_sha: str, clone_path: str):
        return {"status": "success", "docs_extracted": 1, "embeddings_stored": 1}

    @activity.defn(name="cleanup_clone_activity")
    async def mock_cleanup(clone_path: str, r_id: str | None = None):
        nonlocal cleanup_called
        cleanup_called = True
        return {"status": "deleted", "clone_path": clone_path}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-inc-doc-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[IncrementalIngestWorkflow],
            activities=[
                mock_delete_embeddings,
                mock_fetch_files,
                mock_chunk_repo,
                mock_embed_store,
                mock_extract_docs,
                mock_cleanup,
            ],
        ):
            input_payload = IncrementalIngestInput(
                repo_id=repo_id,
                repo_full_name="devorbyx/doc-push",
                commit_sha=commit_sha,
                branch="main",
                added_files=[],
                modified_files=["README.md"],
                removed_files=[],
            )

            handle = await env.client.start_workflow(
                IncrementalIngestWorkflow.run,
                input_payload,
                id=f"repo-incremental-{repo_id}-{commit_sha}",
                task_queue=task_queue,
            )

            result = await handle.result()

            assert result["status"] == "completed"
            assert result["chunks_count"] == 0
            assert result["embed_result"] is None
            assert embed_called is False
            assert cleanup_called is True


@pytest.mark.asyncio
async def test_workflow_failure_guaranteed_cleanup(temp_repo_dir):
    """Verify ephemeral directories are strictly wiped even when an activity throws."""
    repo_id = str(uuid.uuid4())
    commit_sha = "failsha"
    cleanup_called = False

    @activity.defn(name="delete_file_embeddings_activity")
    async def mock_delete_embeddings(r_id: str, file_paths: list[str]):
        return {"deleted": 0}

    @activity.defn(name="fetch_specific_files_activity")
    async def mock_fetch_files(
        r_id: str,
        repo_full_name: str,
        branch: str,
        installation_id: int | None,
        file_paths: list[str] | None,
    ):
        return {
            "path": temp_repo_dir,
            "method": "contents_api",
            "files_requested": 1,
            "files_fetched": ["main.ts"],
            "files_missing": [],
        }

    @activity.defn(name="chunk_repo_activity")
    async def mock_chunk_failing(clone_path: str):
        raise ApplicationError("Simulated Tree-sitter fatal crash")

    @activity.defn(name="cleanup_clone_activity")
    async def mock_cleanup(clone_path: str, r_id: str | None = None):
        nonlocal cleanup_called
        cleanup_called = True
        return {"status": "deleted", "clone_path": clone_path}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-inc-fail-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[IncrementalIngestWorkflow],
            activities=[
                mock_delete_embeddings,
                mock_fetch_files,
                mock_chunk_failing,
                mock_cleanup,
            ],
        ):
            input_payload = IncrementalIngestInput(
                repo_id=repo_id,
                repo_full_name="devorbyx/failing-inc",
                commit_sha=commit_sha,
                branch="main",
                added_files=["main.ts"],
            )

            handle = await env.client.start_workflow(
                IncrementalIngestWorkflow.run,
                input_payload,
                id=f"repo-incremental-{repo_id}-{commit_sha}",
                task_queue=task_queue,
            )

            with pytest.raises(WorkflowFailureError):
                await handle.result()

            assert cleanup_called is True


# =============================================================================
# 4. Trigger Helper & Duplicate Collision Safety Tests
# =============================================================================


@pytest.mark.asyncio
async def test_start_incremental_ingestion_and_deduplication():
    """Verify start_incremental_ingestion formats ID and returns existing handle on collision."""
    repo_id = str(uuid.uuid4())

    commit_sha = "d00dcafe1234"

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-inc-dup-{uuid.uuid4()}"

        handle1 = await start_incremental_ingestion(
            client=env.client,
            repo_id=repo_id,
            repo_full_name="devorbyx/dup-test",
            commit_sha=commit_sha,
            task_queue=task_queue,
        )
        expected_wid = f"repo-incremental-{repo_id}-{commit_sha}"
        assert handle1.id == expected_wid

        handle2 = await start_incremental_ingestion(
            client=env.client,
            repo_id=repo_id,
            repo_full_name="devorbyx/dup-test",
            commit_sha=commit_sha,
            task_queue=task_queue,
        )
        assert handle2.id == handle1.id


# =============================================================================
# 5. Package Re-export Compatibility Tests
# =============================================================================


def test_src_incremental_module_reexports():
    """Verify that imports from both app and src packages match identically."""
    from app.activities.incremental import delete_file_embeddings_activity as app_del
    from app.activities.incremental import fetch_specific_files_activity as app_fetch
    from app.workflows.incremental_ingestion import IncrementalIngestWorkflow as app_wf
    from src.activities.incremental import delete_file_embeddings_activity as src_del
    from src.activities.incremental import fetch_specific_files_activity as src_fetch
    from src.workflows.incremental_ingestion import IncrementalIngestWorkflow as src_wf

    assert app_del is src_del
    assert app_fetch is src_fetch
    assert app_wf is src_wf
