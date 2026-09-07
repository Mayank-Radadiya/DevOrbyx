"""Tests for GDPR/CCPA automated data deletion activities (Task 182)."""

import json
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.deletion_activities import (
    cancel_org_active_runs_activity,
    chunked_vector_purge_activity,
    final_purge_org_activity,
    record_compliance_audit_activity,
    relational_cascade_delete_activity,
)


@pytest.fixture(autouse=True)
def _no_heartbeat():
    """Stub out activity.heartbeat() since tests run without a Temporal worker context."""
    with patch("app.activities.deletion_activities.activity.heartbeat"):
        yield


def _mock_pool(conn: MagicMock) -> MagicMock:
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    return pool


def _db_conn(execute_results=None, fetch_results=None, fetchrow_result=None) -> MagicMock:
    conn = MagicMock()
    conn.execute = AsyncMock(side_effect=execute_results)
    conn.fetch = AsyncMock(return_value=fetch_results if fetch_results is not None else [])
    conn.fetchrow = AsyncMock(return_value=fetchrow_result)
    return conn


@pytest.mark.asyncio
async def test_chunked_vector_purge_activity_loops_exactly_4_times():
    """Chunked Deletion Test: Mocking 5000, 5000, 5000, 150 rows loops exactly 4 times."""
    test_org_id = str(uuid.uuid4())
    conn = _db_conn(
        execute_results=[
            "DELETE 5000",
            "DELETE 5000",
            "DELETE 5000",
            "DELETE 150",
        ]
    )
    pool = _mock_pool(conn)

    with patch(
        "app.activities.deletion_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await chunked_vector_purge_activity(
            {"org_id": test_org_id, "table": "embeddings", "batch_size": 5000}
        )

    assert res["status"] == "success"
    assert res["iterations"] == 4
    assert res["total_deleted"] == 15150
    assert conn.execute.await_count == 4

    # Verify query and parameter binding
    sql, org_arg, batch_arg = conn.execute.await_args_list[0].args
    assert "DELETE FROM embeddings" in sql
    assert "LIMIT $2" in sql
    assert org_arg == test_org_id
    assert batch_arg == 5000


@pytest.mark.asyncio
async def test_chunked_vector_purge_activity_single_batch_exit():
    """When fewer than batch_size rows exist, exits in a single iteration."""
    test_org_id = str(uuid.uuid4())
    conn = _db_conn(execute_results=["DELETE 42"])
    pool = _mock_pool(conn)

    with patch(
        "app.activities.deletion_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await chunked_vector_purge_activity(
            {"org_id": test_org_id, "table": "embeddings", "batch_size": 5000}
        )

    assert res["status"] == "success"
    assert res["iterations"] == 1
    assert res["total_deleted"] == 42
    assert conn.execute.await_count == 1


@pytest.mark.asyncio
async def test_chunked_vector_purge_disallows_invalid_table():
    """Rejects tables outside the vector table allowlist to prevent SQL injection."""
    with pytest.raises(ApplicationError, match="Disallowed vector table"):
        await chunked_vector_purge_activity(
            {"org_id": str(uuid.uuid4()), "table": "users; DROP TABLE users;--"}
        )


@pytest.mark.asyncio
async def test_cancel_org_active_runs_activity():
    """Cancels in-flight runs and returns list of cancelled run IDs."""
    test_org_id = str(uuid.uuid4())
    run_1 = str(uuid.uuid4())
    run_2 = str(uuid.uuid4())

    conn = _db_conn(fetch_results=[{"id": run_1}, {"id": run_2}])
    pool = _mock_pool(conn)

    with patch(
        "app.activities.deletion_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await cancel_org_active_runs_activity({"org_id": test_org_id})

    assert res["status"] == "success"
    assert res["cancelled_runs"] == 2
    assert res["run_ids"] == [run_1, run_2]
    assert conn.fetch.await_count == 1
    sql = conn.fetch.await_args.args[0]
    assert "UPDATE runs" in sql
    assert "SET status = 'cancelled'::run_status" in sql


@pytest.mark.asyncio
async def test_relational_cascade_delete_activity_bypasses_append_only():
    """Sets app.bypass_append_only and cascades across relational tables."""
    test_org_id = str(uuid.uuid4())
    conn = _db_conn(execute_results=["SET", "DELETE 3", "DELETE 5", "DELETE 2", "DELETE 1"])
    pool = _mock_pool(conn)

    with (
        patch(
            "app.activities.deletion_activities.get_db_pool",
            new=AsyncMock(return_value=pool),
        ),
        patch(
            "app.activities.deletion_activities.secrets_manager.destroy_secret",
            return_value=True,
        ),
    ):
        res = await relational_cascade_delete_activity({"org_id": test_org_id})

    assert res["status"] == "success"
    assert res["org_id"] == test_org_id

    # Verify SET app.bypass_append_only was executed first
    executed_sqls = [call.args[0] for call in conn.execute.await_args_list]
    assert any("SET app.bypass_append_only = 'on'" in s for s in executed_sqls)
    assert any("DELETE FROM runs" in s for s in executed_sqls)
    assert any("DELETE FROM repos" in s for s in executed_sqls)
    assert any("DELETE FROM slack_installations" in s for s in executed_sqls)
    assert any("DELETE FROM org_memberships" in s for s in executed_sqls)


@pytest.mark.asyncio
async def test_final_purge_org_activity():
    """Deletes root org record from orgs table."""
    test_org_id = str(uuid.uuid4())
    conn = _db_conn(execute_results=["DELETE 1"])
    pool = _mock_pool(conn)

    with patch(
        "app.activities.deletion_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await final_purge_org_activity({"org_id": test_org_id})

    assert res["status"] == "success"
    assert res["deleted_orgs"] == 1
    assert "DELETE FROM orgs WHERE id = $1::uuid" in conn.execute.await_args.args[0]


@pytest.mark.asyncio
async def test_record_compliance_audit_activity_zero_pii():
    """Verifies compliance proof in compliance_logs contains ZERO PII."""
    test_org_id = str(uuid.uuid4())
    test_log_id = str(uuid.uuid4())

    conn = _db_conn(fetchrow_result={"id": test_log_id})
    pool = _mock_pool(conn)

    with patch(
        "app.activities.deletion_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await record_compliance_audit_activity(
            {
                "org_id": test_org_id,
                "action": "gdpr_erasure",
                "status": "completed",
                "metadata": {
                    "purged_records": 15150,
                    "embeddings_deleted": 15150,
                    "cancelled_runs": 2,
                    # Deliberately attempt to sneak PII to verify it is sanitized/ignored:
                    "user_email": "leaked@acme.com",
                    "user_name": "John Doe",
                },
            }
        )

    assert res["status"] == "success"
    assert res["log_id"] == test_log_id

    # Verify query and sanitized metadata JSON
    insert_sql, action, status, metadata_json = conn.fetchrow.await_args.args
    assert "INSERT INTO compliance_logs" in insert_sql
    assert action == "gdpr_erasure"
    assert status == "completed"

    parsed_meta = json.loads(metadata_json)
    assert parsed_meta["org_id"] == test_org_id
    assert parsed_meta["purged_records"] == 15150
    assert "user_email" not in parsed_meta
    assert "user_name" not in parsed_meta
    assert "leaked@acme.com" not in metadata_json
    assert "John Doe" not in metadata_json


@pytest.mark.asyncio
async def test_organization_deletion_workflow_execution():
    """Verifies end-to-end activity orchestration of OrganizationDeletionWorkflow."""
    from app.workflows.deletion_workflow import OrganizationDeletionWorkflow

    test_org_id = str(uuid.uuid4())
    wf = OrganizationDeletionWorkflow()

    executed_activities: list[str] = []

    async def fake_execute_activity(activity_fn, payload, **kwargs):
        name = getattr(activity_fn, "__name__", str(activity_fn))
        executed_activities.append(name)
        if name == "cancel_org_active_runs_activity":
            return {"status": "success", "cancelled_runs": 2, "run_ids": ["r1", "r2"]}
        if name == "chunked_vector_purge_activity":
            return {"status": "success", "total_deleted": 5000, "iterations": 1}
        if name == "relational_cascade_delete_activity":
            return {"status": "success", "deleted": {"runs": 2, "repos": 1, "org_memberships": 3}}
        if name == "final_purge_org_activity":
            return {"status": "success", "deleted_orgs": 1}
        if name == "record_compliance_audit_activity":
            return {"status": "success", "org_id": test_org_id, "log_id": "log-abc-123"}
        return {"status": "success"}

    with patch("temporalio.workflow.execute_activity", side_effect=fake_execute_activity):
        res = await wf.run({"org_id": test_org_id})

    assert res["status"] == "completed"
    assert res["org_id"] == test_org_id
    assert res["compliance_log"]["log_id"] == "log-abc-123"
    assert executed_activities == [
        "cancel_org_active_runs_activity",
        "chunked_vector_purge_activity",
        "chunked_vector_purge_activity",
        "relational_cascade_delete_activity",
        "final_purge_org_activity",
        "record_compliance_audit_activity",
    ]
