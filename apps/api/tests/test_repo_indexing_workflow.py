"""Tests for RepositoryIndexWorkflow & IncrementalIndexWorkflow (Epic 25, Task 136).

Includes:
1. Full Repository Indexing Workflow execution & state transitions
2. IncrementalIndexWorkflow with The Incremental Deletion Test (removals & updates)
3. Worker registration verification
"""

import uuid
from typing import Any

import pytest
from temporalio import activity
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.embedding_activities import (
    chunk_codebase_activity,
    cleanup_clone_directory_activity,
    clear_repo_code_embeddings_activity,
    delete_code_embeddings_for_files_activity,
    embed_and_upsert_activity,
    fetch_and_filter_activity,
    fetch_and_filter_specific_files_activity,
)
from app.workers.ingestion_worker import (
    ALL_INGESTION_ACTIVITIES,
    ALL_INGESTION_WORKFLOWS,
)
from app.workflows.repo_indexing_workflow import (
    IncrementalIndexInput,
    IncrementalIndexWorkflow,
    RepoIndexingInput,
    RepositoryIndexWorkflow,
)

# =============================================================================
# 1. Full Repository Indexing Workflow Tests
# =============================================================================


@pytest.mark.asyncio
async def test_repository_index_workflow_success():
    """Verifies full RepositoryIndexWorkflow end-to-end execution."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    commit_sha = "f00ba21234567890abcdef1234567890abcdef12"

    async with await WorkflowEnvironment.start_time_skipping() as env:
        # Mock activities
        @activity.defn(name="update_repo_status")
        async def mock_update_repo_status(
            rid: str, status: str, err: str | None = None
        ) -> dict[str, Any]:
            return {"repo_id": rid, "status": status, "updated": True}

        @activity.defn(name="fetch_and_filter_activity")
        async def mock_fetch_and_filter(
            rid: str, rfn: str, branch: str = "main", inst_id: int | None = None
        ) -> dict[str, Any]:
            return {
                "clone_path": "/tmp/mock/clone",
                "commit_sha": commit_sha,
                "eligible_files": ["src/index.ts", "src/utils.ts"],
                "total_scanned": 10,
                "total_eligible": 2,
                "skipped_secrets": 1,
            }

        @activity.defn(name="clear_repo_code_embeddings_activity")
        async def mock_clear_embeddings(rid: str) -> dict[str, Any]:
            return {"repo_id": rid, "deleted": 5}

        @activity.defn(name="chunk_codebase_activity")
        async def mock_chunk_codebase(
            path: str, files: list[str] | None = None
        ) -> list[dict[str, Any]]:
            return [
                {"file_path": "src/index.ts", "chunk_index": 0, "content": "chunk1"},
                {"file_path": "src/utils.ts", "chunk_index": 0, "content": "chunk2"},
            ]

        @activity.defn(name="embed_and_upsert_activity")
        async def mock_embed_and_upsert(
            rid: str, sha: str, chunks: list[dict[str, Any]], oid: str | None = None
        ) -> dict[str, Any]:
            return {
                "status": "success",
                "repo_id": rid,
                "commit_sha": sha,
                "chunks_indexed": len(chunks),
                "batches_processed": 1,
            }

        @activity.defn(name="cleanup_clone_directory_activity")
        async def mock_cleanup(path: str) -> dict[str, bool]:
            return {"cleaned": True, "path": path}

        task_queue = f"test-rag-queue-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RepositoryIndexWorkflow],
            activities=[
                mock_update_repo_status,
                mock_fetch_and_filter,
                mock_clear_embeddings,
                mock_chunk_codebase,
                mock_embed_and_upsert,
                mock_cleanup,
            ],
        ):
            input_payload = RepoIndexingInput(
                repo_id=repo_id,
                org_id=org_id,
                repo_full_name="acme/devorbit-engine",
                default_branch="main",
            )

            result = await env.client.execute_workflow(
                RepositoryIndexWorkflow.run,
                input_payload,
                id=f"test-repo-index-{uuid.uuid4()}",
                task_queue=task_queue,
            )

            assert result["status"] == "completed"
            assert result["repo_id"] == repo_id
            assert result["commit_sha"] == commit_sha
            assert result["files_indexed"] == 2
            assert result["chunks_indexed"] == 2
            assert result["batches_processed"] == 1


# =============================================================================
# 2. Incremental Deletion & Sync Workflow Tests
# =============================================================================


@pytest.mark.asyncio
async def test_incremental_deletion_test():
    """THE INCREMENTAL DELETION TEST (Task Brief Suggested Test).

    Simulates a GitHub push event where `utils/math.ts` is in the removed array.
    Asserts that the workflow successfully deletes all rows matching that file_path and repo_id.
    """
    repo_id = str(uuid.uuid4())
    commit_sha = "c0ffee1234567890abcdef1234567890abcdef12"

    deleted_paths_captured: list[str] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:

        @activity.defn(name="delete_code_embeddings_for_files_activity")
        async def mock_delete_embeddings(rid: str, paths: list[str]) -> dict[str, Any]:
            deleted_paths_captured.extend(paths)
            return {"repo_id": rid, "requested": len(paths), "deleted": len(paths) * 2}

        @activity.defn(name="fetch_and_filter_specific_files_activity")
        async def mock_fetch_specific(
            rid: str,
            rfn: str,
            branch: str = "main",
            inst_id: int | None = None,
            paths: list[str] | None = None,
        ) -> dict[str, Any]:
            return {"clone_path": "", "commit_sha": commit_sha, "eligible_files": []}

        @activity.defn(name="cleanup_clone_directory_activity")
        async def mock_cleanup(path: str) -> dict[str, bool]:
            return {"cleaned": True, "path": path}

        task_queue = f"test-inc-queue-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[IncrementalIndexWorkflow],
            activities=[
                mock_delete_embeddings,
                mock_fetch_specific,
                mock_cleanup,
            ],
        ):
            input_payload = IncrementalIndexInput(
                repo_id=repo_id,
                repo_full_name="acme/devorbit-engine",
                commit_sha=commit_sha,
                removed_files=["utils/math.ts"],
                added_files=[],
                modified_files=[],
            )

            result = await env.client.execute_workflow(
                IncrementalIndexWorkflow.run,
                input_payload,
                id=f"test-inc-delete-{uuid.uuid4()}",
                task_queue=task_queue,
            )

            assert result["status"] == "completed"
            assert result["repo_id"] == repo_id
            assert result["chunks_deleted"] == 2
            assert result["chunks_indexed"] == 0
            assert "utils/math.ts" in deleted_paths_captured


@pytest.mark.asyncio
async def test_incremental_index_workflow_modified_file():
    """Verifies pushing a commit modifying a file deletes stale chunks and re-indexes that file."""
    repo_id = str(uuid.uuid4())
    commit_sha = "d00d1e1234567890abcdef1234567890abcdef12"

    deleted_paths_captured: list[str] = []
    indexed_chunks_captured: list[dict[str, Any]] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:

        @activity.defn(name="delete_code_embeddings_for_files_activity")
        async def mock_delete_embeddings(rid: str, paths: list[str]) -> dict[str, Any]:
            deleted_paths_captured.extend(paths)
            return {"repo_id": rid, "requested": len(paths), "deleted": len(paths)}

        @activity.defn(name="fetch_and_filter_specific_files_activity")
        async def mock_fetch_specific(
            rid: str,
            rfn: str,
            branch: str = "main",
            inst_id: int | None = None,
            paths: list[str] | None = None,
        ) -> dict[str, Any]:
            return {
                "clone_path": "/tmp/sparse/clone",
                "commit_sha": commit_sha,
                "eligible_files": ["src/service.ts"],
                "total_eligible": 1,
            }

        @activity.defn(name="chunk_codebase_activity")
        async def mock_chunk_codebase(
            path: str, files: list[str] | None = None
        ) -> list[dict[str, Any]]:
            return [
                {
                    "file_path": "src/service.ts",
                    "chunk_index": 0,
                    "content": "updated service code",
                },
            ]

        @activity.defn(name="embed_and_upsert_activity")
        async def mock_embed_and_upsert(
            rid: str, sha: str, chunks: list[dict[str, Any]], oid: str | None = None
        ) -> dict[str, Any]:
            indexed_chunks_captured.extend(chunks)
            return {
                "status": "success",
                "repo_id": rid,
                "commit_sha": sha,
                "chunks_indexed": len(chunks),
                "batches_processed": 1,
            }

        @activity.defn(name="cleanup_clone_directory_activity")
        async def mock_cleanup(path: str) -> dict[str, bool]:
            return {"cleaned": True, "path": path}

        task_queue = f"test-inc-mod-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[IncrementalIndexWorkflow],
            activities=[
                mock_delete_embeddings,
                mock_fetch_specific,
                mock_chunk_codebase,
                mock_embed_and_upsert,
                mock_cleanup,
            ],
        ):
            input_payload = IncrementalIndexInput(
                repo_id=repo_id,
                repo_full_name="acme/devorbit-engine",
                commit_sha=commit_sha,
                modified_files=["src/service.ts"],
            )

            result = await env.client.execute_workflow(
                IncrementalIndexWorkflow.run,
                input_payload,
                id=f"test-inc-mod-{uuid.uuid4()}",
                task_queue=task_queue,
            )

            assert result["status"] == "completed"
            assert result["repo_id"] == repo_id
            assert result["chunks_deleted"] == 1
            assert result["chunks_indexed"] == 1
            assert "src/service.ts" in deleted_paths_captured
            assert len(indexed_chunks_captured) == 1
            assert indexed_chunks_captured[0]["file_path"] == "src/service.ts"


# =============================================================================
# 3. Worker Registration Verification
# =============================================================================


def test_worker_registers_rag_workflows_and_activities():
    """Verifies that RAG workflows and activities are properly registered."""
    workflow_names = [
        getattr(w, "_workflow_name", getattr(w, "__name__", str(w)))
        for w in ALL_INGESTION_WORKFLOWS
    ]
    assert (
        "RepositoryIndexWorkflow" in workflow_names
        or RepositoryIndexWorkflow in ALL_INGESTION_WORKFLOWS
    )
    assert (
        "IncrementalIndexWorkflow" in workflow_names
        or IncrementalIndexWorkflow in ALL_INGESTION_WORKFLOWS
    )

    # Check activities
    activity_names = [
        getattr(a, "_activity_name", getattr(a, "__name__", str(a)))
        for a in ALL_INGESTION_ACTIVITIES
    ]
    assert (
        "fetch_and_filter_activity" in activity_names
        or fetch_and_filter_activity in ALL_INGESTION_ACTIVITIES
    )
    assert (
        "chunk_codebase_activity" in activity_names
        or chunk_codebase_activity in ALL_INGESTION_ACTIVITIES
    )
    assert (
        "embed_and_upsert_activity" in activity_names
        or embed_and_upsert_activity in ALL_INGESTION_ACTIVITIES
    )
    assert (
        "delete_code_embeddings_for_files_activity" in activity_names
        or delete_code_embeddings_for_files_activity in ALL_INGESTION_ACTIVITIES
    )
    assert (
        "clear_repo_code_embeddings_activity" in activity_names
        or clear_repo_code_embeddings_activity in ALL_INGESTION_ACTIVITIES
    )
    assert (
        "fetch_and_filter_specific_files_activity" in activity_names
        or fetch_and_filter_specific_files_activity in ALL_INGESTION_ACTIVITIES
    )
    assert (
        "cleanup_clone_directory_activity" in activity_names
        or cleanup_clone_directory_activity in ALL_INGESTION_ACTIVITIES
    )
