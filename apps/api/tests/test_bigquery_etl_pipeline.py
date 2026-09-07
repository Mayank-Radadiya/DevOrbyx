"""Unit and integration tests for BigQuery Data Warehousing ETL Pipeline (Task 189)."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from google.auth.credentials import AnonymousCredentials
from google.cloud import bigquery
from google.cloud.exceptions import NotFound
from temporalio.client import ScheduleAlreadyRunningError

from app.activities.bigquery_activities import (
    ORGANIZATION_ACTIVITY_TABLE,
    PARTITION_FIELD,
    RUNS_ANALYTICS_TABLE,
    TOKEN_BURN_TABLE,
    _resolve_schema_path,
    ensure_table_exists,
    extract_bigquery_deltas_activity,
    load_table_batch,
    transform_bigquery_deltas_activity,
    transform_organization_activity_record,
    transform_run_record,
    transform_token_burn_record,
)
from app.workflows.bigquery_sync_workflow import (
    _BIGQUERY_RETRY,
    BIGQUERY_SYNC_CRON,
    BIGQUERY_SYNC_SCHEDULE_ID,
    BigQuerySyncWorkflow,
    ensure_bigquery_sync_schedule,
    start_bigquery_sync_workflow,
)


@pytest.fixture
def mock_bq_client():
    """Returns a BigQuery Client with AnonymousCredentials for offline testing."""
    return bigquery.Client(project="devorbyx-test", credentials=AnonymousCredentials())


# ---------------------------------------------------------------------------
# 1. Schema Validation Tests
# ---------------------------------------------------------------------------


def test_schema_files_exist_and_partition_by_created_at(mock_bq_client):
    """Verifies all 3 schemas exist and configure created_at as a REQUIRED TIMESTAMP."""
    tables = [
        ("runs_analytics.json", RUNS_ANALYTICS_TABLE),
        ("token_burn_metrics.json", TOKEN_BURN_TABLE),
        ("organization_activity.json", ORGANIZATION_ACTIVITY_TABLE),
    ]

    for filename, _table_name in tables:
        schema_path = _resolve_schema_path(filename)
        assert schema_path.exists(), f"Schema file {filename} does not exist"

        schema = mock_bq_client.schema_from_json(str(schema_path))
        assert len(schema) > 0

        # Find created_at field
        created_at = next((f for f in schema if f.name == PARTITION_FIELD), None)
        assert created_at is not None, f"{filename} missing {PARTITION_FIELD} field"
        assert created_at.field_type == "TIMESTAMP"
        assert created_at.mode == "REQUIRED"


def test_ensure_table_exists_configures_day_partitioning():
    """Verifies ensure_table_exists creates table with DAY partitioning on created_at."""
    client = MagicMock(spec=bigquery.Client)
    client.project = "test-proj"
    client.get_dataset.side_effect = NotFound("not found")
    client.get_table.side_effect = NotFound("not found")

    schema = [
        bigquery.SchemaField("id", "STRING", mode="REQUIRED"),
        bigquery.SchemaField("created_at", "TIMESTAMP", mode="REQUIRED"),
    ]

    table_ref = ensure_table_exists(
        client=client,
        dataset_id="test_dataset",
        table_name="runs_analytics",
        schema=schema,
        partition_field="created_at",
        location="US",
    )

    assert table_ref.table_id == "runs_analytics"
    client.create_dataset.assert_called_once()
    client.create_table.assert_called_once()

    created_table = client.create_table.call_args[0][0]
    assert created_table.time_partitioning.field == "created_at"
    assert created_table.time_partitioning.type_ == bigquery.TimePartitioningType.DAY


# ---------------------------------------------------------------------------
# 2. The ETL Transform Test
# ---------------------------------------------------------------------------


def test_etl_transform_run_record_with_nested_json(mock_bq_client):
    """The ETL Transform Test: Pass raw PostgreSQL run record containing nested JSON metadata.

    Asserts that the output dictionary perfectly matches the BigQuery target schema
    without throwing validation errors.
    """
    run_id = uuid.uuid4()
    org_id = uuid.uuid4()
    repo_id = uuid.uuid4()
    issue_id = uuid.uuid4()
    user_id = uuid.uuid4()
    approver_id = uuid.uuid4()
    created_at = datetime(2026, 9, 6, 12, 0, 0, tzinfo=UTC)
    updated_at = datetime(2026, 9, 6, 12, 10, 0, tzinfo=UTC)

    nested_plan = {
        "summary": "Implement BigQuery sync ETL activity",
        "steps": [
            {"step": 1, "description": "Extract delta from PostgreSQL", "tools": ["sql"]},
            {"step": 2, "description": "Normalize payload JSON", "tools": ["transform"]},
            {"step": 3, "description": "Stream load to BigQuery", "tools": ["bigquery"]},
        ],
        "metadata": {
            "version": "1.0",
            "flags": ["enterprise", "gdpr_compliant"],
            "depth": 2,
        },
    }

    nested_edit_history = [
        {
            "edited_at": "2026-09-06T12:05:00Z",
            "editor": str(user_id),
            "reason": "Add partition field created_at",
            "changes": {"added_steps": [3]},
        }
    ]

    raw_pg_record = {
        "id": run_id,
        "org_id": org_id,
        "repo_id": repo_id,
        "issue_id": issue_id,
        "triggered_by_user_id": user_id,
        "approved_by_user_id": approver_id,
        "status": "completed",
        "temporal_workflow_id": "wf-run-12345",
        "plan": nested_plan,
        "plan_edit_history": nested_edit_history,
        "rejection_reason": None,
        "pr_url": "https://github.com/org/repo/pull/42",
        "pr_number": 42,
        "branch_name": "feat/bigquery-sync",
        "sandbox_id": "sbx-998877",
        "model_name": "claude-3-5-sonnet-20240620",
        "total_cost": Decimal("0.024500"),
        "is_byok_execution": False,
        "created_at": created_at,
        "updated_at": updated_at,
        # Future schema evolution: unexpected column added to Postgres
        "unmapped_future_col": {"extra_nested_data": [1, 2, 3]},
    }

    transformed = transform_run_record(raw_pg_record, synced_at="2026-09-06T12:15:00Z")

    # Load target schema
    schema_path = _resolve_schema_path("runs_analytics.json")
    schema = mock_bq_client.schema_from_json(str(schema_path))

    # Assert all REQUIRED fields are present and valid
    for field in schema:
        assert field.name in transformed, f"Missing field in output: {field.name}"
        val = transformed[field.name]

        if field.mode == "REQUIRED":
            assert val is not None, f"Required field {field.name} is None"

        if val is not None:
            if field.field_type == "STRING":
                assert isinstance(val, str), f"{field.name} should be string, got {type(val)}"
            elif field.field_type == "INTEGER":
                assert isinstance(val, int), f"{field.name} should be int, got {type(val)}"
            elif field.field_type == "FLOAT":
                assert isinstance(val, (float, int)), (
                    f"{field.name} should be float, got {type(val)}"
                )
            elif field.field_type == "BOOLEAN":
                assert isinstance(val, bool), f"{field.name} should be bool, got {type(val)}"
            elif field.field_type == "TIMESTAMP":
                assert isinstance(val, str), f"{field.name} should be ISO string, got {type(val)}"
                # Must parse cleanly as ISO datetime
                datetime.fromisoformat(val)

    # Verify stringified JSON
    parsed_plan = json.loads(transformed["plan"])
    assert parsed_plan == nested_plan
    parsed_history = json.loads(transformed["plan_edit_history"])
    assert parsed_history == nested_edit_history

    # Verify Decimal converted to float
    assert transformed["total_cost"] == 0.0245
    assert isinstance(transformed["total_cost"], float)

    # Verify UUIDs converted to string
    assert transformed["id"] == str(run_id)
    assert transformed["org_id"] == str(org_id)
    assert transformed["repo_id"] == str(repo_id)

    # Verify extra column passed through without crash
    assert "unmapped_future_col" in transformed


def test_transform_token_burn_record(mock_bq_client):
    """Verifies token burn record transformation adheres to token_burn_metrics schema."""
    token_id = uuid.uuid4()
    run_id = uuid.uuid4()
    org_id = uuid.uuid4()

    raw_token_record = {
        "id": token_id,
        "run_id": run_id,
        "org_id": org_id,
        "repo_id": None,
        "actor_id": None,
        "event_type": "LLM_CALL",
        "summary_text": "LLM call gpt-4o: 150 prompt tokens, 50 completion tokens, cost $0.003500",
        "cost_delta": Decimal("0.003500"),
        "created_at": datetime(2026, 9, 6, 12, 0, 0, tzinfo=UTC),
        "model_name": None,  # should be parsed from summary
        "prompt_tokens": None,  # should be parsed from summary
        "completion_tokens": None,  # should be parsed from summary
    }

    transformed = transform_token_burn_record(raw_token_record)

    schema_path = _resolve_schema_path("token_burn_metrics.json")
    schema = mock_bq_client.schema_from_json(str(schema_path))

    for field in schema:
        assert field.name in transformed
        val = transformed[field.name]
        if field.mode == "REQUIRED":
            assert val is not None

    assert transformed["model_name"] == "gpt-4o"
    assert transformed["prompt_tokens"] == 150
    assert transformed["completion_tokens"] == 50
    assert transformed["total_tokens"] == 200
    assert transformed["cost_delta"] == 0.0035


def test_transform_organization_activity_record(mock_bq_client):
    """Verifies audit log transformation adheres to organization_activity schema."""
    audit_id = uuid.uuid4()
    org_id = uuid.uuid4()

    raw_audit = {
        "id": audit_id,
        "org_id": org_id,
        "actor_id": str(uuid.uuid4()),
        "action": "repo.connected",
        "target_type": "repository",
        "target_id": str(uuid.uuid4()),
        "metadata": {"repo_name": "DevOrbyx/core", "private": True},
        "created_at": datetime(2026, 9, 6, 11, 30, 0, tzinfo=UTC),
    }

    transformed = transform_organization_activity_record(raw_audit)

    schema_path = _resolve_schema_path("organization_activity.json")
    schema = mock_bq_client.schema_from_json(str(schema_path))

    for field in schema:
        assert field.name in transformed
        val = transformed[field.name]
        if field.mode == "REQUIRED":
            assert val is not None

    assert transformed["action"] == "repo.connected"
    assert json.loads(transformed["metadata"]) == {"repo_name": "DevOrbyx/core", "private": True}


# ---------------------------------------------------------------------------
# 3. BigQuery Load Job & Schema Evolution Tests
# ---------------------------------------------------------------------------


def test_load_table_batch_configures_ignore_unknown_values():
    """Verifies that BigQuery load jobs set ignore_unknown_values=True and DAY partitioning."""
    client = MagicMock(spec=bigquery.Client)
    client.project = "test-proj"
    client.get_dataset.return_value = MagicMock()
    client.get_table.return_value = MagicMock()
    client.schema_from_json.return_value = [
        bigquery.SchemaField("id", "STRING", mode="REQUIRED"),
        bigquery.SchemaField("repo_id", "STRING", mode="REQUIRED"),
        bigquery.SchemaField("status", "STRING", mode="REQUIRED"),
        bigquery.SchemaField("created_at", "TIMESTAMP", mode="REQUIRED"),
    ]

    schema_path = _resolve_schema_path("runs_analytics.json")
    records = [
        {
            "id": str(uuid.uuid4()),
            "repo_id": str(uuid.uuid4()),
            "status": "completed",
            "created_at": "2026-09-06T12:00:00Z",
            # Unknown column that doesn't exist in BigQuery schema
            "unexpected_new_db_column": "value",
        }
    ]

    mock_load_job = MagicMock()
    mock_load_job.job_id = "job-test-12345"
    client.load_table_from_json.return_value = mock_load_job

    result = load_table_batch(
        client=client,
        dataset_id="devorbyx_analytics",
        table_name=RUNS_ANALYTICS_TABLE,
        records=records,
        schema_path=schema_path,
    )

    assert result["status"] == "success"
    assert result["rows_loaded"] == 1
    mock_load_job.result.assert_called_once()

    # Inspect the job_config passed to load_table_from_json
    _, call_kwargs = client.load_table_from_json.call_args
    job_config = call_kwargs["job_config"]
    assert job_config.ignore_unknown_values is True
    assert job_config.write_disposition == bigquery.WriteDisposition.WRITE_APPEND
    assert job_config.time_partitioning.field == "created_at"
    assert job_config.time_partitioning.type_ == bigquery.TimePartitioningType.DAY


def test_load_table_batch_skips_when_empty():
    """Verifies that an empty batch skips gracefully without making API load requests."""
    client = MagicMock(spec=bigquery.Client)
    schema_path = _resolve_schema_path("runs_analytics.json")

    result = load_table_batch(
        client=client,
        dataset_id="devorbyx_analytics",
        table_name=RUNS_ANALYTICS_TABLE,
        records=[],
        schema_path=schema_path,
    )

    assert result["status"] == "skipped_empty"
    assert result["rows_loaded"] == 0
    client.load_table_from_json.assert_not_called()


# ---------------------------------------------------------------------------
# 4. Extraction & Activity Integration Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_extract_bigquery_deltas_activity():
    """Verifies extract_bigquery_deltas_activity fetches delta rows from PostgreSQL."""
    mock_pool = MagicMock()
    mock_conn = AsyncMock()

    mock_runs = [
        {
            "id": uuid.uuid4(),
            "repo_id": uuid.uuid4(),
            "status": "completed",
            "created_at": datetime(2026, 9, 6, 10, 0, 0, tzinfo=UTC),
            "updated_at": datetime(2026, 9, 6, 11, 0, 0, tzinfo=UTC),
        }
    ]
    mock_audit = [
        {
            "id": uuid.uuid4(),
            "org_id": uuid.uuid4(),
            "action": "user.login",
            "target_type": "user",
            "created_at": datetime(2026, 9, 6, 10, 30, 0, tzinfo=UTC),
        }
    ]
    mock_tokens = [
        {
            "id": uuid.uuid4(),
            "run_id": uuid.uuid4(),
            "event_type": "LLM_CALL",
            "summary_text": "LLM call: 100 prompt tokens, 20 completion tokens",
            "cost_delta": Decimal("0.001"),
            "created_at": datetime(2026, 9, 6, 10, 45, 0, tzinfo=UTC),
            "model_name": "claude-3-5-sonnet",
            "prompt_tokens": 100,
            "completion_tokens": 20,
        }
    ]

    mock_conn.fetch.side_effect = [mock_runs, mock_audit, mock_tokens]
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    with patch("app.activities.bigquery_activities.get_db_pool", AsyncMock(return_value=mock_pool)):
        result = await extract_bigquery_deltas_activity(
            {"last_sync_timestamp": "2026-09-06T09:00:00Z"}
        )

    assert len(result["runs"]) == 1
    assert len(result["audit_logs"]) == 1
    assert len(result["token_events"]) == 1
    assert mock_conn.fetch.call_count == 3


@pytest.mark.asyncio
async def test_transform_bigquery_deltas_activity():
    """Verifies transform_bigquery_deltas_activity transforms records into BigQuery payload."""
    payload = {
        "runs": [
            {
                "id": uuid.uuid4(),
                "repo_id": uuid.uuid4(),
                "status": "completed",
                "plan": {"step": 1},
                "total_cost": Decimal("0.05"),
                "created_at": datetime(2026, 9, 6, 10, 0, 0, tzinfo=UTC),
            }
        ],
        "token_events": [
            {
                "id": uuid.uuid4(),
                "summary_text": "LLM call: 100 prompt tokens, 50 completion tokens",
                "created_at": datetime(2026, 9, 6, 10, 0, 0, tzinfo=UTC),
            }
        ],
        "audit_logs": [
            {
                "id": uuid.uuid4(),
                "org_id": uuid.uuid4(),
                "action": "member.joined",
                "target_type": "org",
                "created_at": datetime(2026, 9, 6, 10, 0, 0, tzinfo=UTC),
            }
        ],
    }

    result = await transform_bigquery_deltas_activity(payload)
    assert len(result["runs"]) == 1
    assert isinstance(result["runs"][0]["plan"], str)
    assert len(result["token_burn_metrics"]) == 1
    assert len(result["organization_activity"]) == 1
    assert "synced_at" in result


# ---------------------------------------------------------------------------
# 5. Temporal Workflow & Retry Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_bigquery_sync_workflow_run():
    """Verifies BigQuerySyncWorkflow coordinates extract -> transform -> load cleanly."""
    executed_activities: list[str] = []

    async def fake_execute_activity(activity_fn, payload, **kwargs):
        name = getattr(activity_fn, "__name__", str(activity_fn))
        executed_activities.append(name)
        if name == "extract_bigquery_deltas_activity":
            return {"runs": [{}], "token_events": [{}], "audit_logs": [{}]}
        if name == "transform_bigquery_deltas_activity":
            return {
                "synced_at": "2026-09-06T12:00:00Z",
                "runs": [{"id": "run-1"}],
                "token_burn_metrics": [{"id": "token-1"}],
                "organization_activity": [{"id": "org-1"}],
            }
        if name == "load_bigquery_tables_activity":
            return {
                "runs_analytics": {"status": "success", "rows_loaded": 1},
                "token_burn_metrics": {"status": "success", "rows_loaded": 1},
                "organization_activity": {"status": "success", "rows_loaded": 1},
            }
        return {}

    wf = BigQuerySyncWorkflow()
    with patch("temporalio.workflow.execute_activity", side_effect=fake_execute_activity):
        res = await wf.run({"lookback_minutes": 60})

    assert res["status"] == "success"
    assert res["runs_count"] == 1
    assert res["token_metrics_count"] == 1
    assert res["organization_activity_count"] == 1
    assert executed_activities == [
        "extract_bigquery_deltas_activity",
        "transform_bigquery_deltas_activity",
        "load_bigquery_tables_activity",
    ]


def test_bigquery_sync_retry_policy():
    """Verifies BigQuery retry policy is configured for transient API rate limits."""
    assert _BIGQUERY_RETRY.initial_interval.total_seconds() == 5
    assert _BIGQUERY_RETRY.backoff_coefficient == 2.0
    assert _BIGQUERY_RETRY.maximum_attempts == 5
    assert _BIGQUERY_RETRY.maximum_interval.total_seconds() == 300


@pytest.mark.asyncio
async def test_ensure_bigquery_sync_schedule():
    """Verifies hourly cron schedule creation and idempotent updates."""
    client = MagicMock()
    client.create_schedule = AsyncMock()
    client.get_schedule_handle = MagicMock()

    # 1. Fresh schedule creation
    await ensure_bigquery_sync_schedule(client, task_queue="test-queue")
    client.create_schedule.assert_called_once()
    schedule_id, schedule_obj = client.create_schedule.call_args[0]
    assert schedule_id == BIGQUERY_SYNC_SCHEDULE_ID
    assert schedule_obj.spec.cron_expressions == [BIGQUERY_SYNC_CRON]

    # 2. Existing schedule update
    client.create_schedule.side_effect = ScheduleAlreadyRunningError()
    handle = MagicMock()
    handle.update = AsyncMock()
    client.get_schedule_handle.return_value = handle

    await ensure_bigquery_sync_schedule(client, task_queue="test-queue")
    handle.update.assert_called_once()


@pytest.mark.asyncio
async def test_start_bigquery_sync_workflow():
    """Verifies manual start helper."""
    client = MagicMock()
    client.start_workflow = AsyncMock(return_value=MagicMock())

    handle = await start_bigquery_sync_workflow(
        client=client,
        task_queue="test-queue",
        workflow_id="manual-test-1",
        input_data={"lookback_minutes": 120},
    )

    assert handle is not None
    client.start_workflow.assert_called_once()
    _, kwargs = client.start_workflow.call_args
    assert kwargs["id"] == "manual-test-1"
    assert kwargs["task_queue"] == "test-queue"
