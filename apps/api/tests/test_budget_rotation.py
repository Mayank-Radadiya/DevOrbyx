"""Tests for budget period rotation activity + workflow registration (Task 110)."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.activities.budget_activities import rotate_budget_periods_activity


@pytest.mark.asyncio
async def test_rotate_resets_elapsed_monthly_caps():
    pool = MagicMock()
    pool.acquire.return_value.__aenter__ = AsyncMock(return_value=MagicMock())
    pool.acquire.return_value.__aexit__ = AsyncMock(return_value=False)
    conn = pool.acquire.return_value.__aenter__.return_value
    conn.fetch = AsyncMock(return_value=[{"id": "cap-1"}, {"id": "cap-2"}])

    with patch("app.activities.budget_activities.get_db_pool", AsyncMock(return_value=pool)):
        result = await rotate_budget_periods_activity({})

    assert result["status"] == "success"
    assert result["rotated_count"] == 2
    assert result["rotated_cap_ids"] == ["cap-1", "cap-2"]
    sql = conn.fetch.call_args.args[0]
    assert "per_repo_monthly" in sql and "per_org_monthly" in sql
    assert "per_issue" not in sql.split("IN (")[1].split(")")[0]
    assert "period_start IS NULL" in sql


@pytest.mark.asyncio
async def test_rotate_noop_when_nothing_elapsed():
    pool = MagicMock()
    pool.acquire.return_value.__aenter__ = AsyncMock(return_value=MagicMock())
    pool.acquire.return_value.__aexit__ = AsyncMock(return_value=False)
    conn = pool.acquire.return_value.__aenter__.return_value
    conn.fetch = AsyncMock(return_value=[])

    with patch("app.activities.budget_activities.get_db_pool", AsyncMock(return_value=pool)):
        result = await rotate_budget_periods_activity(None)

    assert result == {"status": "success", "rotated_count": 0, "rotated_cap_ids": []}


def test_budget_rotation_schedule_registered():
    from app.workers.ingestion_worker import (
        ALL_INGESTION_ACTIVITIES,
        ALL_INGESTION_WORKFLOWS,
    )
    from app.workflows.budget_rotation_workflow import BudgetRotationWorkflow

    assert BudgetRotationWorkflow in ALL_INGESTION_WORKFLOWS
    assert any(
        getattr(a, "__name__", "") == "rotate_budget_periods_activity"
        for a in ALL_INGESTION_ACTIVITIES
    )
