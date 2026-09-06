"""Unit tests for Temporal Worker BigQuery sync workflow and activities shims (Task 189)."""

from __future__ import annotations

import sys
from pathlib import Path

_REPO_ROOT = str(Path(__file__).resolve().parents[4])
_API_DIR = str(Path(__file__).resolve().parents[3] / "api")
for _p in (_REPO_ROOT, _API_DIR):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from unittest.mock import patch

import pytest

from apps.workers.temporal.activities.bigquery_activities import (
    ORGANIZATION_ACTIVITY_TABLE,
    PARTITION_FIELD,
    RUNS_ANALYTICS_TABLE,
    TOKEN_BURN_TABLE,
    extract_bigquery_deltas_activity,
    load_bigquery_tables_activity,
    transform_bigquery_deltas_activity,
    transform_run_record,
)
from apps.workers.temporal.workflows.bigquery_sync_workflow import (
    BIGQUERY_SYNC_CRON,
    BIGQUERY_SYNC_SCHEDULE_ID,
    BigQuerySyncWorkflow,
)


def test_temporal_shims_export_all_components():
    """Verifies that apps.workers.temporal re-exports match the workflow/activity signatures."""
    assert RUNS_ANALYTICS_TABLE == "runs_analytics"
    assert TOKEN_BURN_TABLE == "token_burn_metrics"
    assert ORGANIZATION_ACTIVITY_TABLE == "organization_activity"
    assert PARTITION_FIELD == "created_at"
    assert BIGQUERY_SYNC_CRON == "0 * * * *"
    assert BIGQUERY_SYNC_SCHEDULE_ID == "bigquery-sync-hourly"
    assert callable(extract_bigquery_deltas_activity)
    assert callable(transform_bigquery_deltas_activity)
    assert callable(load_bigquery_tables_activity)
    assert callable(transform_run_record)


@pytest.mark.asyncio
async def test_worker_workflow_execution():
    """Verifies BigQuerySyncWorkflow execution when imported via apps.workers.temporal."""
    fake_activities = []

    async def fake_exec(act, payload, **kwargs):
        name = getattr(act, "__name__", str(act))
        fake_activities.append(name)
        if name == "extract_bigquery_deltas_activity":
            return {"runs": [{"id": "r1", "repo_id": "rep1", "status": "completed"}]}
        if name == "transform_bigquery_deltas_activity":
            return {
                "synced_at": "2026-09-06T12:00:00Z",
                "runs": [{"id": "r1", "repo_id": "rep1", "status": "completed"}],
                "token_burn_metrics": [],
                "organization_activity": [],
            }
        if name == "load_bigquery_tables_activity":
            return {"runs_analytics": {"status": "success", "rows_loaded": 1}}
        return {}

    wf = BigQuerySyncWorkflow()
    with patch("temporalio.workflow.execute_activity", side_effect=fake_exec):
        res = await wf.run({})

    assert res["status"] == "success"
    assert res["runs_count"] == 1
    assert fake_activities == [
        "extract_bigquery_deltas_activity",
        "transform_bigquery_deltas_activity",
        "load_bigquery_tables_activity",
    ]
