"""Tests for repository-metrics aggregation Temporal activities (Epic 8, Task 3)."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.activities.metrics_activities import (
    _compute_row,
    calculate_repo_metrics_activity,
    fetch_active_repo_ids_activity,
    upsert_repo_metrics_activity,
)


def _mock_pool(conn: MagicMock) -> MagicMock:
    """Pool mock whose acquire() yields `conn` via async context manager."""
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    return pool


def _db_conn(fetchrow_results=None, fetch_results=None) -> MagicMock:
    conn = MagicMock()
    conn.fetchrow = AsyncMock(side_effect=fetchrow_results)
    conn.fetch = AsyncMock(return_value=fetch_results if fetch_results is not None else [])
    conn.executemany = AsyncMock()
    return conn


@pytest.mark.asyncio
async def test_fetch_active_repo_ids_returns_uuid_strings():
    """Selects only active repos and returns their ids as strings."""
    id_one, id_two = uuid.uuid4(), uuid.uuid4()
    conn = _db_conn(fetch_results=[{"id": id_one}, {"id": id_two}])
    pool = _mock_pool(conn)

    with patch(
        "app.activities.metrics_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        ids = await fetch_active_repo_ids_activity()

    assert ids == [str(id_one), str(id_two)]
    sql = conn.fetch.await_args.args[0]
    assert "FROM repos" in sql
    assert "is_active" in sql


def test_compute_row_spec_math():
    """10 reviews (8 approved) + 5 violations (2 critical) -> exact metric row."""
    date = datetime(2026, 8, 23, tzinfo=UTC)
    row = _compute_row(date=date, pr_total=10, pr_approved=8, violations=5, critical=2)

    assert row == {
        "date": date,
        "total_pr_reviews": 10,
        "approved_prs": 8,
        "ai_approval_rate": 80.0,
        "total_guardrail_violations": 5,
        "critical_violations": 2,
    }


def test_compute_row_rounding():
    """1/3 approved rounds to 33.33, not 33.333..."""
    row = _compute_row(datetime(2026, 8, 23, tzinfo=UTC), 3, 1, 0, 0)
    assert row["ai_approval_rate"] == 33.33


def test_compute_row_zero_reviews_gives_zero_rate():
    """Zero denominator -> rate 0.0, never ZeroDivisionError."""
    row = _compute_row(datetime(2026, 8, 23, tzinfo=UTC), 0, 0, 4, 1)
    assert row["ai_approval_rate"] == 0.0
    assert row["total_guardrail_violations"] == 4
    assert row["critical_violations"] == 1


@pytest.mark.asyncio
async def test_calculate_repo_metrics_activity_aggregates_window():
    """Aggregates both source tables over the previous full UTC day."""
    repo_id = str(uuid.uuid4())
    conn = _db_conn(
        fetchrow_results=[
            {"pr_total": 10, "pr_approved": 8},
            {"violations": 5, "critical": 2},
        ]
    )
    pool = _mock_pool(conn)

    with patch(
        "app.activities.metrics_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await calculate_repo_metrics_activity(repo_id)

    assert res["repo_id"] == repo_id
    assert res["total_pr_reviews"] == 10
    assert res["approved_prs"] == 8
    assert res["ai_approval_rate"] == 80.0
    assert res["total_guardrail_violations"] == 5
    assert res["critical_violations"] == 2

    # Two queries: ai_actions then guardrail_logs, both bound to the repo.
    ai_args = conn.fetchrow.await_args_list[0].args
    guard_args = conn.fetchrow.await_args_list[1].args
    ai_sql = ai_args[0]
    guard_sql = guard_args[0]
    assert "FROM ai_actions" in ai_sql
    assert "FROM guardrail_logs" in guard_sql
    assert str(ai_args[1]) == repo_id

    # Strict previous-full-UTC-day window as bound parameters (half-open [start, end)).
    for sql in (ai_sql, guard_sql):
        assert "created_at >= $2" in sql
        assert "created_at < $3" in sql

    expected_end = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    expected_start = expected_end - timedelta(days=1)

    # Both queries share the same [start, end) bounds.
    for args in (ai_args, guard_args):
        assert args[2] == expected_start
        assert args[3] == expected_end

    # Stored date derives from the computed window start, never a second clock read.
    assert res["date"] == expected_start
    assert res["date"] == ai_args[2]


@pytest.mark.asyncio
async def test_calculate_repo_metrics_activity_zero_activity():
    """Repo with no activity yields all-zero metrics and rate 0.0."""
    repo_id = str(uuid.uuid4())
    conn = _db_conn(
        fetchrow_results=[
            {"pr_total": 0, "pr_approved": 0},
            {"violations": 0, "critical": 0},
        ]
    )
    pool = _mock_pool(conn)

    with patch(
        "app.activities.metrics_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await calculate_repo_metrics_activity(repo_id)

    assert res["total_pr_reviews"] == 0
    assert res["approved_prs"] == 0
    assert res["ai_approval_rate"] == 0.0
    assert res["total_guardrail_violations"] == 0
    assert res["critical_violations"] == 0


@pytest.mark.asyncio
async def test_upsert_repo_metrics_uses_on_conflict_do_update():
    """Upserts rows idempotently via ON CONFLICT (repo_id, date) DO UPDATE."""
    repo_id = str(uuid.uuid4())
    date = datetime(2026, 8, 23, tzinfo=UTC)
    rows = [
        {
            "repo_id": repo_id,
            "date": date,
            "total_pr_reviews": 10,
            "approved_prs": 8,
            "ai_approval_rate": 80.0,
            "total_guardrail_violations": 5,
            "critical_violations": 2,
        }
    ]
    conn = _db_conn()
    pool = _mock_pool(conn)

    with patch(
        "app.activities.metrics_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        count = await upsert_repo_metrics_activity(rows)

    assert count == 1
    sql, params = conn.executemany.await_args.args
    assert "INSERT INTO repo_metrics" in sql
    assert "ON CONFLICT (repo_id, date) DO UPDATE SET" in sql
    assert "updated_at = now()" in sql
    row_params = params[0]
    assert row_params[0] == repo_id
    assert row_params[1] == date
    assert row_params[2] == 10
    assert row_params[3] == 8
    assert row_params[6] == 2
    # numeric(5,2) column gets a Decimal, not a float.
    assert isinstance(row_params[4], Decimal)


@pytest.mark.asyncio
async def test_upsert_repo_metrics_accepts_iso_string_dates():
    """Temporal JSON round-trip delivers dates as ISO strings; asyncpg needs datetimes."""
    repo_id = str(uuid.uuid4())
    date = datetime(2026, 8, 25, tzinfo=UTC)
    rows = [
        {
            "repo_id": repo_id,
            "date": date.isoformat(),
            "total_pr_reviews": 1,
            "approved_prs": 0,
            "ai_approval_rate": 0.0,
            "total_guardrail_violations": 0,
            "critical_violations": 0,
        }
    ]
    conn = _db_conn()
    pool = _mock_pool(conn)

    with patch(
        "app.activities.metrics_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        count = await upsert_repo_metrics_activity(rows)

    assert count == 1
    _, params = conn.executemany.await_args.args
    assert params[0][1] == date
    assert isinstance(params[0][1], datetime)


@pytest.mark.asyncio
async def test_upsert_empty_rows_skips_db():
    """No rows -> no DB round-trip, returns 0."""
    conn = _db_conn()
    pool = _mock_pool(conn)
    get_pool = AsyncMock(return_value=pool)

    with patch("app.activities.metrics_activities.get_db_pool", new=get_pool):
        count = await upsert_repo_metrics_activity([])

    assert count == 0
    get_pool.assert_not_awaited()
    conn.executemany.assert_not_awaited()


@pytest.mark.asyncio
async def test_upsert_multiple_rows_single_executemany():
    """Batch of rows goes out as one executemany call."""
    dates = datetime(2026, 8, 23, tzinfo=UTC)
    rows = [
        {
            "repo_id": str(uuid.uuid4()),
            "date": dates,
            "total_pr_reviews": n,
            "approved_prs": 0,
            "ai_approval_rate": 0.0,
            "total_guardrail_violations": 0,
            "critical_violations": 0,
        }
        for n in range(3)
    ]
    conn = _db_conn()
    pool = _mock_pool(conn)

    with patch(
        "app.activities.metrics_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        count = await upsert_repo_metrics_activity(rows)

    assert count == 3
    assert conn.executemany.await_count == 1
    assert len(conn.executemany.await_args.args[1]) == 3
