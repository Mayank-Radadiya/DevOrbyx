"""Tests for data-retention Temporal activities (Task 105, Task 2)."""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.exceptions import ApplicationError

from app.activities.retention_activities import (
    _batched_delete,
    delete_expired_tokens_activity,
    hard_delete_expired_accounts_activity,
    prune_old_logs_activity,
)


@pytest.fixture(autouse=True)
def _no_heartbeat():
    """activity.heartbeat() requires a worker context; stub it out."""
    with patch("app.activities.retention_activities.activity.heartbeat"):
        yield


def _mock_pool(conn: MagicMock) -> MagicMock:
    """Pool mock whose acquire() yields `conn` via async context manager."""
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    return pool


def _db_conn(execute_results=None) -> MagicMock:
    conn = MagicMock()
    conn.execute = AsyncMock(side_effect=execute_results)
    conn.fetch = AsyncMock(return_value=[])
    return conn


@pytest.mark.asyncio
async def test_batched_delete_loops_until_empty_and_sleeps_between_batches():
    """Drains batches until 'DELETE 0', sleeping between non-empty batches."""
    conn = _db_conn(execute_results=["DELETE 5000", "DELETE 0"])
    pool = _mock_pool(conn)

    with patch(
        "app.activities.retention_activities.asyncio.sleep", new_callable=AsyncMock
    ) as sleep_mock:
        total = await _batched_delete(pool, "audit_logs", "created_at", datetime.now(UTC), 5000)

    assert total == 5000
    assert conn.execute.await_count == 2
    sleep_mock.assert_awaited_once_with(0.25)
    sql = conn.execute.await_args_list[0].args[0]
    assert "DELETE FROM audit_logs WHERE created_at < $1" in sql
    assert "LIMIT $2" in sql


@pytest.mark.asyncio
async def test_prune_old_logs_activity_success():
    """Prunes every allowlisted table and reports per-table totals + ISO cutoff."""
    conn = _db_conn(execute_results=["DELETE 4", "DELETE 0"] * 2)
    pool = _mock_pool(conn)

    with (
        patch(
            "app.activities.retention_activities.get_db_pool",
            new=AsyncMock(return_value=pool),
        ),
        patch("app.activities.retention_activities.asyncio.sleep", new_callable=AsyncMock),
    ):
        res = await prune_old_logs_activity({"retention_days": 90, "batch_size": 5000})

    assert res["status"] == "success"
    # audit_logs is owned by the Task 184 archive workflow (immutable S3), never pruned.
    assert res["deleted"] == {"ai_actions": 4, "guardrail_logs": 4}
    cutoff = datetime.fromisoformat(res["cutoff"])
    expected = datetime.now(UTC) - timedelta(days=90)
    assert abs((expected - cutoff).total_seconds()) < 60
    assert conn.execute.await_count == 4


@pytest.mark.asyncio
async def test_prune_old_logs_activity_defaults():
    """Defaults to 90-day retention and 5000-row batches when payload omitted."""
    conn = _db_conn(execute_results=["DELETE 0"] * 2)
    pool = _mock_pool(conn)

    with (
        patch(
            "app.activities.retention_activities.get_db_pool",
            new=AsyncMock(return_value=pool),
        ),
        patch("app.activities.retention_activities.asyncio.sleep", new_callable=AsyncMock),
    ):
        res = await prune_old_logs_activity()

    assert res["status"] == "success"
    args = conn.execute.await_args_list[0].args
    assert args[2] == 5000
    cutoff = datetime.fromisoformat(res["cutoff"])
    expected = datetime.now(UTC) - timedelta(days=90)
    assert abs((expected - cutoff).total_seconds()) < 60


@pytest.mark.asyncio
async def test_prune_old_logs_activity_raises_on_db_failure():
    """Wraps DB failures in ApplicationError."""
    conn = _db_conn()
    conn.execute = AsyncMock(side_effect=RuntimeError("connection reset"))
    pool = _mock_pool(conn)

    with (
        patch(
            "app.activities.retention_activities.get_db_pool",
            new=AsyncMock(return_value=pool),
        ),
        patch("app.activities.retention_activities.asyncio.sleep", new_callable=AsyncMock),
        pytest.raises(ApplicationError, match="connection reset"),
    ):
        await prune_old_logs_activity({"retention_days": 90})


@pytest.mark.asyncio
async def test_delete_expired_tokens_activity_deletes_expired_only():
    """Deletes tokens past expires_at and reports the count."""
    conn = _db_conn(execute_results=["DELETE 7"])
    pool = _mock_pool(conn)

    with patch(
        "app.activities.retention_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await delete_expired_tokens_activity()

    sql = conn.execute.await_args.args[0]
    assert "personal_access_tokens" in sql
    assert "expires_at" in sql
    assert res == {"status": "success", "deleted": {"personal_access_tokens": 7}}


@pytest.mark.asyncio
async def test_hard_delete_expired_accounts_deletes_only_past_grace():
    """Fetches soft-deleted ids past the grace cutoff and hard-deletes them."""
    user_a = str(uuid.uuid4())
    user_b = str(uuid.uuid4())  # deleted_at NULL; must never be purged

    async def fake_fetch(sql, *args):
        if "FROM users" in sql:
            # Insurance against a regression dropping the WHERE predicates:
            # without them this SELECT would match EVERY user (mass purge).
            assert "deleted_at IS NOT NULL" in sql
            assert "deleted_at < $1" in sql
            rows = [
                {"id": user_a, "deleted_at": datetime.now(UTC) - timedelta(days=40)},
                {"id": user_b, "deleted_at": None},
            ]
            cutoff = args[0]
            return [r for r in rows if r["deleted_at"] is not None and r["deleted_at"] < cutoff]
        return []

    conn = _db_conn(execute_results=["DELETE 1"])
    conn.fetch = AsyncMock(side_effect=fake_fetch)
    pool = _mock_pool(conn)

    with patch(
        "app.activities.retention_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await hard_delete_expired_accounts_activity({"grace_days": 31})

    assert res == {"status": "success", "users_deleted": 1, "orgs_deleted": 0}
    assert conn.fetch.await_count == 2  # users + orgs
    assert conn.execute.await_count == 1
    delete_sql, delete_ids = conn.execute.await_args.args
    assert delete_sql.startswith("DELETE FROM users WHERE id = ANY($1::uuid[])")
    assert delete_ids == [user_a]
    assert user_b not in delete_ids


@pytest.mark.asyncio
async def test_hard_delete_expired_accounts_chunks_ids_by_batch_size():
    """Chunks fetched ids into batch_size-sized DELETEs with heartbeats."""
    ids = [str(uuid.uuid4()) for _ in range(5)]

    async def fake_fetch(sql, *args):
        if "FROM users" in sql:
            return [{"id": i} for i in ids]
        return []

    conn = _db_conn(execute_results=["DELETE 2"] * 3)
    conn.fetch = AsyncMock(side_effect=fake_fetch)
    pool = _mock_pool(conn)

    with patch(
        "app.activities.retention_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await hard_delete_expired_accounts_activity({"batch_size": 2})

    assert res == {"status": "success", "users_deleted": 5, "orgs_deleted": 0}
    assert conn.execute.await_count == 3
    chunk_sizes = [len(call.args[1]) for call in conn.execute.await_args_list]
    assert chunk_sizes == [2, 2, 1]


@pytest.mark.asyncio
async def test_hard_delete_expired_accounts_raises_on_db_failure():
    """Wraps DB failures in ApplicationError."""
    conn = _db_conn()
    conn.fetch = AsyncMock(side_effect=RuntimeError("connection refused"))
    pool = _mock_pool(conn)

    with (
        patch(
            "app.activities.retention_activities.get_db_pool",
            new=AsyncMock(return_value=pool),
        ),
        pytest.raises(ApplicationError, match="connection refused"),
    ):
        await hard_delete_expired_accounts_activity({"grace_days": 30})
