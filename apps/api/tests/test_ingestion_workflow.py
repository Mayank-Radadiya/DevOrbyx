"""Tests for Task 172: RepositoryIngestionWorkflow (Initial sync and embedding ingestion).

Covers:
- Successful workflow execution (in_progress -> completed).
- Partial success workflow execution when size ceiling is reached (partial_success).
- Failure path handling with sandbox teardown and error persistence (failed).
- Temporal worker registration verification.
"""

import logging
import uuid
from typing import Any

import pytest
from temporalio import activity
from temporalio.client import WorkflowFailureError
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.ingestion_activities import (
    embed_and_upsert_activity as ingest_embed_and_upsert_activity,
)
from app.activities.ingestion_activities import (
    parse_and_chunk_activity,
    provision_and_clone_activity,
    teardown_sandbox_and_cleanup_activity,
    update_repo_ingestion_status_activity,
)
from app.workers.ingestion_worker import (
    ALL_INGESTION_ACTIVITIES,
    ALL_INGESTION_WORKFLOWS,
)
from app.workflows.ingestion_workflow import (
    RepositoryIngestionInput,
    RepositoryIngestionWorkflow,
)


def test_worker_registration():
    """Verifies that RepositoryIngestionWorkflow and all ingestion activities are registered."""
    assert RepositoryIngestionWorkflow in ALL_INGESTION_WORKFLOWS

    # Check that all 5 activities are in ALL_INGESTION_ACTIVITIES
    assert provision_and_clone_activity in ALL_INGESTION_ACTIVITIES
    assert parse_and_chunk_activity in ALL_INGESTION_ACTIVITIES
    assert ingest_embed_and_upsert_activity in ALL_INGESTION_ACTIVITIES
    assert teardown_sandbox_and_cleanup_activity in ALL_INGESTION_ACTIVITIES
    assert update_repo_ingestion_status_activity in ALL_INGESTION_ACTIVITIES


@pytest.mark.asyncio
async def test_repository_ingestion_workflow_success():
    """Verifies end-to-end happy path: in_progress -> clone -> embed -> completed."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    commit_sha = "abc1234567890def"
    status_history: list[str] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:

        @activity.defn(name="update_repo_ingestion_status_activity")
        async def mock_update_status(
            rid: str, status: str, err: str | None = None
        ) -> dict[str, Any]:
            status_history.append(status)
            return {"repo_id": rid, "status": status}

        @activity.defn(name="provision_and_clone_activity")
        async def mock_provision(
            rid: str,
            rfn: str,
            branch: str = "main",
            inst_id: int | None = None,
            user_id: str | None = None,
            org_id: str | None = None,
        ) -> dict[str, Any]:
            return {
                "clone_path": "/tmp/mock_repo",
                "commit_sha": commit_sha,
                "sandbox_id": "sb-123",
                "provider": "docker",
                "run_id": f"ingest-{rid}",
            }

        @activity.defn(name="parse_and_chunk_activity")
        async def mock_parse_and_chunk(
            clone_path: str,
            rid: str = "",
            chunk_size: int = 1000,
            chunk_overlap: int = 200,
            max_files: int = 10000,
            max_total_bytes: int = 50 * 1024 * 1024,
        ) -> dict[str, Any]:
            return {
                "chunks": [
                    {"chunk_text": "hello", "file_path": "main.py", "chunk_index": 0},
                    {"chunk_text": "world", "file_path": "main.py", "chunk_index": 1},
                ],
                "total_files": 1,
                "total_bytes": 100,
                "total_chunks": 2,
                "truncated": False,
                "status": "completed",
            }

        @activity.defn(name="ingest_embed_and_upsert_activity")
        async def mock_embed(
            rid: str,
            sha: str,
            chunks: list[dict[str, Any]],
            org: str | None = None,
            batch_size: int = 50,
            model: str = "text-embedding-3-small",
        ) -> dict[str, Any]:
            return {"status": "completed", "repo_id": rid, "chunks_indexed": len(chunks)}

        teardown_called = False

        @activity.defn(name="teardown_sandbox_and_cleanup_activity")
        async def mock_teardown(
            sandbox_id: str | None = None,
            provider_name: str | None = None,
            run_id: str = "",
            clone_path: str | None = None,
        ) -> dict[str, Any]:
            nonlocal teardown_called
            teardown_called = True
            return {"cleaned": True}

        task_queue = f"test-ingest-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RepositoryIngestionWorkflow],
            activities=[
                mock_update_status,
                mock_provision,
                mock_parse_and_chunk,
                mock_embed,
                mock_teardown,
            ],
        ):
            input_payload = RepositoryIngestionInput(
                repo_id=repo_id,
                org_id=org_id,
                repo_full_name="acme/devorbit",
                default_branch="main",
            )

            result = await env.client.execute_workflow(
                RepositoryIngestionWorkflow.run,
                input_payload,
                id=f"wf-ingest-{repo_id}",
                task_queue=task_queue,
            )

            assert result["status"] == "completed"
            assert result["repo_id"] == repo_id
            assert result["chunks_indexed"] == 2
            assert result["truncated"] is False
            assert teardown_called is True
            assert status_history == ["in_progress", "completed"]


@pytest.mark.asyncio
async def test_repository_ingestion_workflow_partial_success():
    """Verifies that truncation sets partial_success status."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    status_history: list[str] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:

        @activity.defn(name="update_repo_ingestion_status_activity")
        async def mock_update_status(
            rid: str, status: str, err: str | None = None
        ) -> dict[str, Any]:
            status_history.append(status)
            return {"repo_id": rid, "status": status}

        @activity.defn(name="provision_and_clone_activity")
        async def mock_provision(
            rid: str,
            rfn: str,
            branch: str = "main",
            inst_id: int | None = None,
            user_id: str | None = None,
            org_id: str | None = None,
        ) -> dict[str, Any]:
            return {
                "clone_path": "/tmp/mock_repo",
                "commit_sha": "sha-999",
                "sandbox_id": "sb-999",
                "provider": "docker",
                "run_id": f"ingest-{rid}",
            }

        @activity.defn(name="parse_and_chunk_activity")
        async def mock_parse_and_chunk(
            clone_path: str,
            rid: str = "",
            chunk_size: int = 1000,
            chunk_overlap: int = 200,
            max_files: int = 10000,
            max_total_bytes: int = 50 * 1024 * 1024,
        ) -> dict[str, Any]:
            chunk = {"chunk_text": "truncated content", "file_path": "a.py", "chunk_index": 0}
            return {
                "chunks": [chunk],
                "total_files": 10000,
                "total_bytes": 50 * 1024 * 1024,
                "total_chunks": 1,
                "truncated": True,
                "status": "partial_success",
            }

        @activity.defn(name="ingest_embed_and_upsert_activity")
        async def mock_embed(
            rid: str,
            sha: str,
            chunks: list[dict[str, Any]],
            org: str | None = None,
            batch_size: int = 50,
            model: str = "text-embedding-3-small",
        ) -> dict[str, Any]:
            return {"status": "completed", "repo_id": rid, "chunks_indexed": 1}

        @activity.defn(name="teardown_sandbox_and_cleanup_activity")
        async def mock_teardown(
            sandbox_id: str | None = None,
            provider_name: str | None = None,
            run_id: str = "",
            clone_path: str | None = None,
        ) -> dict[str, Any]:
            return {"cleaned": True}

        task_queue = f"test-ingest-partial-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RepositoryIngestionWorkflow],
            activities=[
                mock_update_status,
                mock_provision,
                mock_parse_and_chunk,
                mock_embed,
                mock_teardown,
            ],
        ):
            input_payload = RepositoryIngestionInput(
                repo_id=repo_id,
                org_id=org_id,
                repo_full_name="acme/devorbit-huge",
            )

            result = await env.client.execute_workflow(
                RepositoryIngestionWorkflow.run,
                input_payload,
                id=f"wf-ingest-partial-{repo_id}",
                task_queue=task_queue,
            )

            assert result["status"] == "partial_success"
            assert result["truncated"] is True
            assert status_history == ["in_progress", "partial_success"]


@pytest.mark.asyncio
async def test_repository_ingestion_workflow_failure_and_teardown():
    """Verifies that upon failure, teardown runs and status is marked 'failed'."""
    repo_id = str(uuid.uuid4())
    status_history: list[str] = []
    teardown_called = False

    async with await WorkflowEnvironment.start_time_skipping() as env:

        @activity.defn(name="update_repo_ingestion_status_activity")
        async def mock_update_status(
            rid: str, status: str, err: str | None = None
        ) -> dict[str, Any]:
            status_history.append(status)
            return {"repo_id": rid, "status": status}

        @activity.defn(name="provision_and_clone_activity")
        async def mock_provision(
            rid: str,
            rfn: str,
            branch: str = "main",
            inst_id: int | None = None,
            user_id: str | None = None,
            org_id: str | None = None,
        ) -> dict[str, Any]:
            return {
                "clone_path": "/tmp/mock_repo_fail",
                "commit_sha": "sha-fail",
                "sandbox_id": "sb-fail",
                "provider": "docker",
                "run_id": f"ingest-{rid}",
            }

        @activity.defn(name="parse_and_chunk_activity")
        async def mock_parse_and_chunk(
            clone_path: str,
            rid: str = "",
            chunk_size: int = 1000,
            chunk_overlap: int = 200,
            max_files: int = 10000,
            max_total_bytes: int = 50 * 1024 * 1024,
        ) -> dict[str, Any]:
            raise RuntimeError("Fatal parse error during scanning")

        @activity.defn(name="ingest_embed_and_upsert_activity")
        async def mock_embed(
            rid: str,
            sha: str,
            chunks: list[dict[str, Any]],
            org: str | None = None,
            batch_size: int = 50,
            model: str = "text-embedding-3-small",
        ) -> dict[str, Any]:
            return {"status": "completed"}

        @activity.defn(name="teardown_sandbox_and_cleanup_activity")
        async def mock_teardown(
            sandbox_id: str | None = None,
            provider_name: str | None = None,
            run_id: str = "",
            clone_path: str | None = None,
        ) -> dict[str, Any]:
            nonlocal teardown_called
            teardown_called = True
            return {"cleaned": True}

        task_queue = f"test-ingest-fail-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RepositoryIngestionWorkflow],
            activities=[
                mock_update_status,
                mock_provision,
                mock_parse_and_chunk,
                mock_embed,
                mock_teardown,
            ],
        ):
            input_payload = RepositoryIngestionInput(
                repo_id=repo_id,
                repo_full_name="acme/devorbit-fail",
            )

            with pytest.raises(WorkflowFailureError):
                await env.client.execute_workflow(
                    RepositoryIngestionWorkflow.run,
                    input_payload,
                    id=f"wf-ingest-fail-{repo_id}",
                    task_queue=task_queue,
                )

            assert teardown_called is True
            assert "in_progress" in status_history
            assert "failed" in status_history


@pytest.mark.asyncio
async def test_ingestion_refusal_is_terminal_without_parsing(monkeypatch):
    from temporalio.exceptions import ApplicationError

    from app.workflows import ingestion_workflow as module

    repo_id = str(uuid.uuid4())
    calls = []
    refusal = ApplicationError(
        "Sandbox execution refused.", type="SandboxExecutionRefused", non_retryable=True
    )

    async def execute(fn, *, args, start_to_close_timeout, retry_policy):
        calls.append((fn.__name__, args))
        if fn is provision_and_clone_activity:
            assert refusal.type in retry_policy.non_retryable_error_types
            raise RuntimeError("activity failure") from refusal

    monkeypatch.setattr(module.workflow, "execute_activity", execute)
    monkeypatch.setattr(module.workflow, "logger", logging.getLogger(__name__))

    with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
        await RepositoryIngestionWorkflow().run(RepositoryIngestionInput(repo_id=repo_id))

    assert exc.value.type == refusal.type
    assert exc.value.non_retryable
    assert [name for name, _ in calls] == [
        "update_repo_ingestion_status_activity",
        "provision_and_clone_activity",
        "update_repo_ingestion_status_activity",
    ]
    assert calls[-1][1] == [repo_id, "failed", "Sandbox execution refused."]
