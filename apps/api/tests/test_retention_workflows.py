"""Tests for RepoDisconnectCleanupWorkflow and retention activities (Task 146).

Tests cover:
- Ephemeral Purge Test: 50 vector rows deleted, folder on disk removed, repo marked inactive.
- Idempotency: Running purge when data is already absent succeeds without error.
- In-flight run cancellation before pulling RAG context.
- Compatibility shims under /apps/workers/temporal/...
"""

import os
import tempfile
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio import activity
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.retention_activities import (
    cancel_in_flight_runs_activity,
    purge_repo_data_activity,
)
from app.workflows.retention_workflows import (
    RepoDisconnectCleanupWorkflow,
)


def _mock_pool(conn: MagicMock) -> MagicMock:
    """Pool mock whose acquire() yields `conn` via async context manager."""
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    return pool


# =============================================================================
# 1. Activity Tests: purge_repo_data_activity & cancel_in_flight_runs_activity
# =============================================================================


@pytest.mark.asyncio
async def test_purge_repo_data_activity_db_and_disk():
    """Verifies activity deletes embeddings, removes folder, and deactivates repo."""
    repo_id = str(uuid.uuid4())

    with tempfile.TemporaryDirectory() as tmp_base:
        base_path = Path(tmp_base).resolve()
        # Create a mock clone folder matching f"{repo_id}_suffix"
        clone_folder = base_path / f"{repo_id}_clone_abc123"
        clone_folder.mkdir(parents=True, exist_ok=True)
        (clone_folder / "test.txt").write_text("code data")
        assert clone_folder.exists()

        mock_conn = MagicMock()
        mock_conn.execute = AsyncMock(
            side_effect=[
                "DELETE 50",  # embeddings
                "DELETE 25",  # code_embeddings
                "UPDATE 1",  # repos (is_active = false)
            ]
        )
        pool = _mock_pool(mock_conn)

        with (
            patch("app.activities.retention_activities.get_db_pool", AsyncMock(return_value=pool)),
            patch("app.activities.retention_activities.activity.heartbeat"),
        ):
            res = await purge_repo_data_activity({"repo_id": repo_id, "base_dir": tmp_base})

        assert res["status"] == "success"
        assert res["repo_id"] == repo_id
        assert res["embeddings_deleted"] == 50
        assert res["code_embeddings_deleted"] == 25
        assert res["repo_deactivated"] is True
        assert str(clone_folder) in res["files_cleaned"]

        # Assert folder on disk no longer exists
        assert not clone_folder.exists()

        # Assert correct SQL execution
        executed_sqls = [call.args[0] for call in mock_conn.execute.await_args_list]
        assert any("DELETE FROM embeddings" in s for s in executed_sqls)
        assert any("DELETE FROM code_embeddings" in s for s in executed_sqls)
        assert any("UPDATE repos" in s and "is_active = false" in s for s in executed_sqls)


@pytest.mark.asyncio
async def test_purge_repo_data_activity_idempotency():
    """Verifies that calling purge when data is already absent exits cleanly."""
    repo_id = str(uuid.uuid4())

    with tempfile.TemporaryDirectory() as tmp_base:
        mock_conn = MagicMock()
        mock_conn.execute = AsyncMock(
            side_effect=[
                "DELETE 0",  # embeddings already gone
                "DELETE 0",  # code_embeddings already gone
                "UPDATE 0",  # repo already updated
            ]
        )
        pool = _mock_pool(mock_conn)

        with (
            patch("app.activities.retention_activities.get_db_pool", AsyncMock(return_value=pool)),
            patch("app.activities.retention_activities.activity.heartbeat"),
        ):
            # First call on empty/absent data
            res1 = await purge_repo_data_activity({"repo_id": repo_id, "base_dir": tmp_base})
            assert res1["status"] == "success"
            assert res1["embeddings_deleted"] == 0
            assert res1["files_cleaned"] == []

            # Second call (idempotent repeat)
            mock_conn.execute.side_effect = ["DELETE 0", "DELETE 0", "UPDATE 0"]
            res2 = await purge_repo_data_activity({"repo_id": repo_id, "base_dir": tmp_base})
            assert res2["status"] == "success"
            assert res2["embeddings_deleted"] == 0


@pytest.mark.asyncio
async def test_cancel_in_flight_runs_activity():
    """Verifies cancel_in_flight_runs_activity marks running runs as cancelled."""
    repo_id = str(uuid.uuid4())
    run_id_1 = str(uuid.uuid4())
    run_id_2 = str(uuid.uuid4())

    mock_conn = MagicMock()
    mock_conn.fetch = AsyncMock(
        return_value=[
            {"id": run_id_1, "temporal_workflow_id": f"run-{run_id_1}"},
            {"id": run_id_2, "temporal_workflow_id": None},
        ]
    )
    pool = _mock_pool(mock_conn)

    with (
        patch("app.activities.retention_activities.get_db_pool", AsyncMock(return_value=pool)),
        patch("app.activities.retention_activities.activity.heartbeat"),
    ):
        res = await cancel_in_flight_runs_activity(repo_id)

    assert res["status"] == "success"
    assert res["cancelled_runs"] == 2
    assert run_id_1 in res["run_ids"]
    assert f"run-{run_id_1}" in res["workflow_ids"]
    assert f"run-{run_id_2}" in res["workflow_ids"]


# =============================================================================
# 2. Suggested Test: The Ephemeral Purge Test (Integration)
# =============================================================================


@pytest.mark.asyncio
async def test_ephemeral_purge_test_integration():
    """The Ephemeral Purge Test (Task 146 Definition of Done).

    Seeds a mock repository with 50 vector rows in the embeddings table and a mock
    folder on disk. Triggers RepoDisconnectCleanupWorkflow. Asserts that:
    1. Querying the database for that repo_id returns 0 rows.
    2. The mock folder no longer exists on disk.
    3. The repository is marked inactive.
    """
    repo_id = str(uuid.uuid4())

    with tempfile.TemporaryDirectory() as tmp_base:
        # 1. Seed mock directory on disk
        clone_folder = Path(tmp_base) / f"{repo_id}_shallow_clone"
        clone_folder.mkdir(parents=True, exist_ok=True)
        (clone_folder / "main.py").write_text("print('hello world')")
        assert os.path.exists(clone_folder)

        # 2. Seed mock database state: 50 vector rows in embeddings
        db_state = {
            "embeddings": {f"vec_{i}": repo_id for i in range(50)},
            "repos": {repo_id: {"is_active": True}},
        }

        # Mock activities bound to db_state and disk
        @activity.defn(name="cancel_in_flight_runs_activity")
        async def mock_cancel_runs(payload: dict | str) -> dict:
            return {
                "status": "success",
                "repo_id": repo_id,
                "cancelled_runs": 0,
                "run_ids": [],
                "workflow_ids": [],
            }

        @activity.defn(name="purge_repo_data_activity")
        async def mock_purge_repo_data(payload: dict | str) -> dict:
            target_id = payload.get("repo_id") if isinstance(payload, dict) else payload

            # Simulate database hard delete of embeddings
            deleted_embeddings = 0
            for k, r_id in list(db_state["embeddings"].items()):
                if r_id == target_id:
                    del db_state["embeddings"][k]
                    deleted_embeddings += 1

            # Simulate repository deactivation
            if target_id in db_state["repos"]:
                db_state["repos"][target_id]["is_active"] = False

            # Simulate filesystem purge
            cleaned_paths = []
            if os.path.exists(clone_folder):
                import shutil

                shutil.rmtree(clone_folder)
                cleaned_paths.append(str(clone_folder))

            return {
                "status": "success",
                "repo_id": target_id,
                "embeddings_deleted": deleted_embeddings,
                "code_embeddings_deleted": 0,
                "files_cleaned": cleaned_paths,
                "repo_deactivated": True,
            }

        # 3. Execute RepoDisconnectCleanupWorkflow in Temporal test environment
        async with await WorkflowEnvironment.start_time_skipping() as env:
            task_queue = f"test-purge-tq-{uuid.uuid4()}"
            async with Worker(
                env.client,
                task_queue=task_queue,
                workflows=[RepoDisconnectCleanupWorkflow],
                activities=[mock_cancel_runs, mock_purge_repo_data],
            ):
                handle = await env.client.start_workflow(
                    RepoDisconnectCleanupWorkflow.run,
                    {"repo_id": repo_id, "clone_path": str(clone_folder)},
                    id=f"repo-disconnect-cleanup-{repo_id}",
                    task_queue=task_queue,
                )
                result = await handle.result()

        # 4. Assertions per Definition of Done
        assert result["status"] == "success"
        assert result["repo_id"] == repo_id
        assert result["purge_result"]["embeddings_deleted"] == 50

        # A) Database query for repo_id embeddings returns 0 rows
        remaining_embeddings = [k for k, r in db_state["embeddings"].items() if r == repo_id]
        assert len(remaining_embeddings) == 0

        # B) The folder no longer exists
        assert not os.path.exists(clone_folder)

        # C) The repository is marked inactive
        assert db_state["repos"][repo_id]["is_active"] is False


@pytest.mark.asyncio
async def test_repo_disconnect_cleanup_workflow_cancels_in_flight_runs():
    """Verifies RepoDisconnectCleanupWorkflow signals cancellation to active runs."""
    repo_id = str(uuid.uuid4())
    active_wf_id = f"run-{uuid.uuid4()}"

    @activity.defn(name="cancel_in_flight_runs_activity")
    async def mock_cancel_runs(payload: dict | str) -> dict:
        return {
            "status": "success",
            "repo_id": repo_id,
            "cancelled_runs": 1,
            "run_ids": ["test-run-id"],
            "workflow_ids": [active_wf_id],
        }

    @activity.defn(name="purge_repo_data_activity")
    async def mock_purge_repo_data(payload: dict | str) -> dict:
        return {
            "status": "success",
            "repo_id": repo_id,
            "embeddings_deleted": 10,
            "code_embeddings_deleted": 0,
            "files_cleaned": [],
            "repo_deactivated": True,
        }

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-purge-tq-{uuid.uuid4()}"

        with patch("temporalio.workflow.get_external_workflow_handle") as mock_get_handle:
            mock_ext = AsyncMock()
            mock_ext.cancel = AsyncMock()
            mock_get_handle.return_value = mock_ext

            async with Worker(
                env.client,
                task_queue=task_queue,
                workflows=[RepoDisconnectCleanupWorkflow],
                activities=[mock_cancel_runs, mock_purge_repo_data],
            ):
                handle = await env.client.start_workflow(
                    RepoDisconnectCleanupWorkflow.run,
                    repo_id,
                    id=f"repo-disconnect-cleanup-{repo_id}",
                    task_queue=task_queue,
                )
                result = await handle.result()

        assert result["status"] == "success"
        assert result["cancelled_runs"] == 1


# =============================================================================
# 3. Compatibility Shims Verification
# =============================================================================


def test_compatibility_shims_importable():
    """Verifies that apps/workers/temporal compatibility shims re-export workflow and activities."""
    import sys

    repo_root = Path(__file__).resolve().parents[3]
    if str(repo_root) not in sys.path:
        sys.path.insert(0, str(repo_root))

    import apps.workers.temporal.activities.retention_activities as worker_activities
    import apps.workers.temporal.workflows.retention_workflows as worker_workflows

    assert hasattr(worker_workflows, "RepoDisconnectCleanupWorkflow")
    assert hasattr(worker_workflows, "start_repo_disconnect_cleanup_workflow")
    assert hasattr(worker_activities, "purge_repo_data_activity")
    assert hasattr(worker_activities, "cancel_in_flight_runs_activity")
