"""Temporal Activities for BigQuery Data Warehousing ETL Pipeline (Task 189).

Extracts delta telemetry, run metrics, and token expenditures from PostgreSQL,
transforms and normalizes nested JSON fields, and loads them into partitioned
BigQuery tables: runs_analytics, token_burn_metrics, and organization_activity.
"""

from __future__ import annotations

import json
import logging
import os
import re
import uuid as uuid_module
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import google.auth
from google.api_core.exceptions import GoogleAPICallError
from google.auth.credentials import AnonymousCredentials
from google.cloud import bigquery
from google.cloud.exceptions import NotFound
from google.oauth2 import service_account
from temporalio import activity
from temporalio.exceptions import ApplicationError

from app.core.config import settings
from app.core.database import get_db_pool

logger = logging.getLogger("devorbyx.activities.bigquery")

RUNS_ANALYTICS_TABLE = "runs_analytics"
TOKEN_BURN_TABLE = "token_burn_metrics"
ORGANIZATION_ACTIVITY_TABLE = "organization_activity"

VIEW_DAILY_TOKEN_BURN = "v_daily_token_burn"
VIEW_RUN_LATENCY_PERCENTILES = "v_run_latency_percentiles"
VIEW_PLATFORM_ERROR_RATES = "v_platform_error_rates"

ALL_BIGQUERY_VIEWS: list[tuple[str, str]] = [
    (VIEW_DAILY_TOKEN_BURN, "v_daily_token_burn.sql"),
    (VIEW_RUN_LATENCY_PERCENTILES, "v_run_latency_percentiles.sql"),
    (VIEW_PLATFORM_ERROR_RATES, "v_platform_error_rates.sql"),
]

PARTITION_FIELD = "created_at"


def _json_serial(obj: Any) -> Any:
    """JSON serializer for values asyncpg/python objects return (uuid, datetime, Decimal, bytes)."""
    if isinstance(obj, (datetime, date)):
        return obj.isoformat()
    if isinstance(obj, bytes):
        return obj.decode("utf-8", errors="replace")
    if isinstance(obj, uuid_module.UUID):
        return str(obj)
    if isinstance(obj, Decimal):
        return float(obj)
    raise TypeError(f"Type {type(obj)} not serializable")


def _resolve_schema_path(filename: str) -> Path:
    """Finds schema file in repo relative to cwd, file location, or common root."""
    search_roots = [
        Path.cwd(),
        Path(__file__).resolve().parents[4],  # repo root
        Path(__file__).resolve().parents[3],
        Path(__file__).resolve().parents[2],
    ]
    for root in search_roots:
        candidate = root / "infra" / "bigquery" / "schemas" / filename
        if candidate.is_file():
            return candidate
    raise FileNotFoundError(f"BigQuery schema file '{filename}' not found in any search root")


def _resolve_view_path(filename: str) -> Path:
    """Finds SQL view file in repo relative to cwd, file location, or common root."""
    search_roots = [
        Path.cwd(),
        Path(__file__).resolve().parents[4],  # repo root
        Path(__file__).resolve().parents[3],
        Path(__file__).resolve().parents[2],
    ]
    for root in search_roots:
        candidate = root / "infra" / "bigquery" / "views" / filename
        if candidate.is_file():
            return candidate
    raise FileNotFoundError(f"BigQuery SQL view file '{filename}' not found in any search root")


def get_bigquery_client(
    project_id: str | None = None,
    client: bigquery.Client | None = None,
) -> bigquery.Client:
    """Creates or returns an authenticated BigQuery Client.

    Adheres to Service Account Least Privilege (BigQuery Data Editor + Job User).
    Supports explicit JSON/file credentials, ADC, and mock/anonymous credentials for testing.
    """
    if client is not None:
        return client

    proj = (
        project_id
        or getattr(settings, "BIGQUERY_PROJECT_ID", None)
        or os.getenv("BIGQUERY_PROJECT_ID")
        or os.getenv("GCP_PROJECT")
        or os.getenv("GOOGLE_CLOUD_PROJECT")
        or "devorbyx-analytics-prod"
    )

    creds_json = getattr(settings, "BIGQUERY_CREDENTIALS_JSON", None) or os.getenv(
        "BIGQUERY_CREDENTIALS_JSON"
    )
    creds_path = (
        getattr(settings, "BIGQUERY_CREDENTIALS_PATH", None)
        or os.getenv("BIGQUERY_CREDENTIALS_PATH")
        or os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
    )

    if creds_json:
        try:
            info = json.loads(creds_json)
            credentials = service_account.Credentials.from_service_account_info(
                info, scopes=["https://www.googleapis.com/auth/bigquery"]
            )
            return bigquery.Client(project=proj, credentials=credentials)
        except Exception as exc:
            logger.warning("Failed loading credentials from BIGQUERY_CREDENTIALS_JSON: %s", exc)

    if creds_path and os.path.exists(creds_path):
        try:
            credentials = service_account.Credentials.from_service_account_file(
                creds_path, scopes=["https://www.googleapis.com/auth/bigquery"]
            )
            return bigquery.Client(project=proj, credentials=credentials)
        except Exception as exc:
            logger.warning("Failed loading credentials from %s: %s", creds_path, exc)

    try:
        credentials, discovered_project = google.auth.default(
            scopes=["https://www.googleapis.com/auth/bigquery"]
        )
        return bigquery.Client(project=proj or discovered_project, credentials=credentials)
    except Exception as default_err:
        is_prod = getattr(settings, "ENVIRONMENT", "development") == "production"
        if is_prod:
            logger.error(
                "Failed obtaining Google Cloud BigQuery credentials in production: %s",
                default_err,
            )
            raise ApplicationError(f"Missing BigQuery credentials: {default_err}") from default_err
        logger.info(
            "Using AnonymousCredentials for BigQuery client in non-production: %s",
            default_err,
        )
        return bigquery.Client(project=proj, credentials=AnonymousCredentials())


def ensure_table_exists(
    client: bigquery.Client,
    dataset_id: str,
    table_name: str,
    schema: list[bigquery.SchemaField],
    partition_field: str = PARTITION_FIELD,
    location: str = "US",
) -> bigquery.TableReference:
    """Ensures BigQuery dataset and partitioned table exist."""
    dataset_ref = bigquery.DatasetReference(client.project, dataset_id)
    try:
        client.get_dataset(dataset_ref)
    except NotFound:
        dataset = bigquery.Dataset(dataset_ref)
        dataset.location = location
        try:
            client.create_dataset(dataset, exists_ok=True)
            logger.info("Created BigQuery dataset '%s' in location '%s'", dataset_id, location)
        except Exception as err:
            logger.warning("Dataset creation check caught: %s", err)

    table_ref = dataset_ref.table(table_name)
    try:
        client.get_table(table_ref)
    except NotFound:
        table = bigquery.Table(table_ref, schema=schema)
        table.time_partitioning = bigquery.TimePartitioning(
            type_=bigquery.TimePartitioningType.DAY,
            field=partition_field,
        )
        try:
            client.create_table(table, exists_ok=True)
            logger.info(
                "Created partitioned BigQuery table '%s.%s' (partitioned by '%s')",
                dataset_id,
                table_name,
                partition_field,
            )
        except Exception as err:
            logger.warning("Table creation check caught: %s", err)

    return table_ref


def ensure_view_exists(
    client: bigquery.Client,
    dataset_id: str,
    view_name: str,
    view_query: str,
) -> bigquery.TableReference:
    """Ensures BigQuery SQL view exists in dataset with updated query definition."""
    dataset_ref = bigquery.DatasetReference(client.project, dataset_id)
    view_ref = dataset_ref.table(view_name)
    view = bigquery.Table(view_ref)
    view.view_query = view_query

    try:
        existing = client.get_table(view_ref)
        if getattr(existing, "table_type", None) == "VIEW":
            existing.view_query = view_query
            client.update_table(existing, ["view_query"])
            logger.info("Updated BigQuery view '%s.%s'", dataset_id, view_name)
        else:
            logger.warning("Table '%s.%s' exists but is not a VIEW", dataset_id, view_name)
    except NotFound:
        try:
            client.create_table(view, exists_ok=True)
            logger.info("Created BigQuery view '%s.%s'", dataset_id, view_name)
        except Exception as create_err:
            logger.warning("View creation check caught: %s", create_err)
    except Exception as err:
        logger.warning("View check/update caught: %s", err)

    return view_ref


def deploy_bigquery_views(
    client: bigquery.Client,
    dataset_id: str,
    views_to_deploy: list[tuple[str, str]] | None = None,
) -> dict[str, Any]:
    """Deploys or updates all standard BigQuery views for Looker Studio dashboards."""
    views = views_to_deploy or ALL_BIGQUERY_VIEWS
    results: dict[str, Any] = {}

    for view_name, sql_filename in views:
        try:
            view_path = _resolve_view_path(sql_filename)
            raw_sql = view_path.read_text(encoding="utf-8")
            customized_sql = raw_sql.replace("devorbyx_analytics", dataset_id)
            ref = ensure_view_exists(
                client=client,
                dataset_id=dataset_id,
                view_name=view_name,
                view_query=customized_sql,
            )
            results[view_name] = {
                "status": "success",
                "view_name": view_name,
                "dataset_id": dataset_id,
                "table_ref": str(ref),
            }
        except Exception as exc:
            logger.error("Failed deploying BigQuery view %s: %s", view_name, exc)
            results[view_name] = {
                "status": "error",
                "view_name": view_name,
                "error": str(exc),
            }

    return results


# ---------------------------------------------------------------------------
# Transform Functions
# ---------------------------------------------------------------------------


def transform_run_record(
    record: dict[str, Any],
    synced_at: str | None = None,
) -> dict[str, Any]:
    """Transforms a raw PostgreSQL run record for BigQuery runs_analytics table.

    Normalizes UUIDs, stringifies nested JSON (plan, plan_edit_history),
    ensures proper date formatting, and preserves unknown fields for schema evolution.
    """
    now_iso = synced_at or datetime.now(UTC).isoformat()

    def _uuid_str(val: Any) -> str | None:
        return str(val) if val is not None else None

    def _dt_str(val: Any) -> str | None:
        if val is None:
            return None
        if isinstance(val, (datetime, date)):
            return val.isoformat()
        return str(val)

    # Stringify plan JSON metadata
    plan_raw = record.get("plan")
    plan_str = None
    if plan_raw is not None:
        plan_str = (
            plan_raw if isinstance(plan_raw, str) else json.dumps(plan_raw, default=_json_serial)
        )

    # Stringify plan_edit_history JSON metadata
    edit_history_raw = record.get("plan_edit_history")
    edit_history_str = None
    if edit_history_raw is not None:
        edit_history_str = (
            edit_history_raw
            if isinstance(edit_history_raw, str)
            else json.dumps(edit_history_raw, default=_json_serial)
        )

    # Handle total_cost decimal/numeric
    total_cost_val = record.get("total_cost")
    if total_cost_val is not None:
        try:
            total_cost_float = float(total_cost_val)
        except (ValueError, TypeError):
            total_cost_float = 0.0
    else:
        total_cost_float = 0.0

    created_at_dt = record.get("created_at") or datetime.now(UTC)

    transformed: dict[str, Any] = {
        "id": _uuid_str(record.get("id")),
        "org_id": _uuid_str(record.get("org_id")),
        "repo_id": _uuid_str(record.get("repo_id")),
        "issue_id": _uuid_str(record.get("issue_id")),
        "triggered_by_user_id": _uuid_str(record.get("triggered_by_user_id")),
        "approved_by_user_id": _uuid_str(record.get("approved_by_user_id")),
        "status": str(record.get("status") or "unknown"),
        "temporal_workflow_id": record.get("temporal_workflow_id"),
        "plan": plan_str,
        "plan_edit_history": edit_history_str,
        "rejection_reason": record.get("rejection_reason"),
        "pr_url": record.get("pr_url"),
        "pr_number": int(record["pr_number"]) if record.get("pr_number") is not None else None,
        "branch_name": record.get("branch_name"),
        "sandbox_id": record.get("sandbox_id"),
        "model_name": record.get("model_name"),
        "total_cost": total_cost_float,
        "is_byok_execution": bool(record.get("is_byok_execution", False)),
        "created_at": _dt_str(created_at_dt),
        "updated_at": _dt_str(record.get("updated_at")),
        "synced_at": now_iso,
    }

    # Pass-through any extra columns for schema evolution (ignore_unknown_values=True)
    for k, v in record.items():
        if k not in transformed:
            if isinstance(v, (dict, list)):
                transformed[k] = json.dumps(v, default=_json_serial)
            elif isinstance(v, uuid_module.UUID):
                transformed[k] = str(v)
            elif isinstance(v, (datetime, date)):
                transformed[k] = v.isoformat()
            else:
                transformed[k] = v

    return transformed


def transform_token_burn_record(
    record: dict[str, Any],
    synced_at: str | None = None,
) -> dict[str, Any]:
    """Transforms a raw token expenditure or agent event record for token_burn_metrics."""
    now_iso = synced_at or datetime.now(UTC).isoformat()
    summary = str(record.get("summary_text") or "")

    prompt_tokens = record.get("prompt_tokens")
    completion_tokens = record.get("completion_tokens")

    if prompt_tokens is None or prompt_tokens == "":
        m_prompt = re.search(r"(\d+)\s+prompt tokens", summary)
        prompt_tokens = int(m_prompt.group(1)) if m_prompt else 0
    else:
        try:
            prompt_tokens = int(prompt_tokens)
        except (ValueError, TypeError):
            prompt_tokens = 0

    if completion_tokens is None or completion_tokens == "":
        m_comp = re.search(r"(\d+)\s+completion tokens", summary)
        completion_tokens = int(m_comp.group(1)) if m_comp else 0
    else:
        try:
            completion_tokens = int(completion_tokens)
        except (ValueError, TypeError):
            completion_tokens = 0

    total_tokens = record.get("total_tokens")
    if total_tokens is None or total_tokens == "":
        total_tokens = prompt_tokens + completion_tokens
    else:
        try:
            total_tokens = int(total_tokens)
        except (ValueError, TypeError):
            total_tokens = prompt_tokens + completion_tokens

    cost_delta = record.get("cost_delta")
    if cost_delta is not None:
        try:
            cost_delta_float = float(cost_delta)
        except (ValueError, TypeError):
            cost_delta_float = 0.0
    else:
        cost_delta_float = 0.0

    model_name = record.get("model_name")
    if not model_name or model_name == "unknown":
        m_model = re.search(r"LLM call ([\w\.\-]+):", summary)
        if m_model:
            model_name = m_model.group(1)

    created_at_val = record.get("created_at") or record.get("timestamp") or datetime.now(UTC)
    if isinstance(created_at_val, (datetime, date)):
        created_at_str = created_at_val.isoformat()
    else:
        created_at_str = str(created_at_val)

    transformed: dict[str, Any] = {
        "id": str(record.get("id") or uuid_module.uuid4()),
        "run_id": str(record["run_id"]) if record.get("run_id") else None,
        "org_id": str(record["org_id"]) if record.get("org_id") else None,
        "repo_id": str(record["repo_id"]) if record.get("repo_id") else None,
        "actor_id": str(record["actor_id"]) if record.get("actor_id") else None,
        "model_name": str(model_name) if model_name else None,
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": total_tokens,
        "cost_delta": cost_delta_float,
        "event_type": str(record.get("event_type") or "LLM_CALL"),
        "summary_text": summary,
        "created_at": created_at_str,
        "synced_at": now_iso,
    }
    return transformed


def transform_organization_activity_record(
    record: dict[str, Any],
    synced_at: str | None = None,
) -> dict[str, Any]:
    """Transforms a raw audit_logs record for organization_activity table."""
    now_iso = synced_at or datetime.now(UTC).isoformat()

    metadata_raw = record.get("metadata")
    metadata_str = None
    if metadata_raw is not None:
        metadata_str = (
            metadata_raw
            if isinstance(metadata_raw, str)
            else json.dumps(metadata_raw, default=_json_serial)
        )

    created_at_val = record.get("created_at") or datetime.now(UTC)
    if isinstance(created_at_val, (datetime, date)):
        created_at_str = created_at_val.isoformat()
    else:
        created_at_str = str(created_at_val)

    transformed: dict[str, Any] = {
        "id": str(record.get("id") or uuid_module.uuid4()),
        "org_id": str(record.get("org_id")),
        "actor_id": str(record["actor_id"]) if record.get("actor_id") else None,
        "action": str(record.get("action") or "unknown"),
        "target_type": str(record.get("target_type") or "unknown"),
        "target_id": str(record["target_id"]) if record.get("target_id") else None,
        "metadata": metadata_str,
        "created_at": created_at_str,
        "synced_at": now_iso,
    }
    return transformed


# ---------------------------------------------------------------------------
# Activities: Extract, Transform, Load
# ---------------------------------------------------------------------------


@activity.defn(name="extract_bigquery_deltas_activity")
async def extract_bigquery_deltas_activity(
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Extracts runs, audit logs, and token events from PostgreSQL since last sync timestamp."""
    payload = payload or {}
    last_sync = payload.get("last_sync_timestamp")
    lookback_minutes = int(payload.get("lookback_minutes", 65))

    if last_sync:
        if isinstance(last_sync, str):
            cutoff = datetime.fromisoformat(last_sync)
            if cutoff.tzinfo is None:
                cutoff = cutoff.replace(tzinfo=UTC)
        else:
            cutoff = last_sync
    else:
        cutoff = datetime.now(UTC) - timedelta(minutes=lookback_minutes)

    pool = await get_db_pool()
    runs_records: list[dict[str, Any]] = []
    audit_records: list[dict[str, Any]] = []
    token_records: list[dict[str, Any]] = []

    try:
        async with pool.acquire() as conn:
            # 1. Delta runs
            runs_rows = await conn.fetch(
                """
                SELECT * FROM runs
                WHERE updated_at >= $1 OR created_at >= $1
                ORDER BY updated_at ASC
                """,
                cutoff,
            )
            for r in runs_rows:
                runs_records.append(dict(r))

            # 2. Delta audit logs (organization activity)
            audit_rows = await conn.fetch(
                """
                SELECT * FROM audit_logs
                WHERE created_at >= $1
                ORDER BY created_at ASC
                """,
                cutoff,
            )
            for a in audit_rows:
                audit_records.append(dict(a))

            # 3. Token burn events from agent_event_logs left-joined with run_snapshots/runs
            token_rows = await conn.fetch(
                """
                SELECT
                    ael.id,
                    ael.run_id,
                    ael.org_id,
                    ael.repo_id,
                    ael.actor_id,
                    ael.event_type,
                    ael.summary_text,
                    ael.cost_delta,
                    ael.timestamp AS created_at,
                    COALESCE(rs.model_name, r.model_name, 'unknown') AS model_name,
                    (rs.model_parameters->>'prompt_tokens') AS prompt_tokens,
                    (rs.model_parameters->>'completion_tokens') AS completion_tokens
                FROM agent_event_logs ael
                LEFT JOIN runs r ON ael.run_id = r.id
                LEFT JOIN run_snapshots rs ON ael.id = rs.event_id
                WHERE ael.timestamp >= $1
                ORDER BY ael.timestamp ASC
                """,
                cutoff,
            )
            for t in token_rows:
                token_records.append(dict(t))
    except Exception as db_err:
        logger.error("Database extraction query failed: %s", db_err)
        raise ApplicationError(f"Database extraction failed: {db_err}") from db_err

    logger.info(
        "Extracted %d runs, %d audit logs, %d token events since %s",
        len(runs_records),
        len(audit_records),
        len(token_records),
        cutoff.isoformat(),
    )

    return {
        "cutoff": cutoff.isoformat(),
        "runs": runs_records,
        "audit_logs": audit_records,
        "token_events": token_records,
    }


@activity.defn(name="transform_bigquery_deltas_activity")
async def transform_bigquery_deltas_activity(
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Cleans and normalizes extracted PostgreSQL records for BigQuery target schemas."""
    synced_at = datetime.now(UTC).isoformat()
    raw_runs = payload.get("runs", [])
    raw_tokens = payload.get("token_events", [])
    raw_audit = payload.get("audit_logs", [])

    transformed_runs = [transform_run_record(r, synced_at=synced_at) for r in raw_runs]
    transformed_tokens = [transform_token_burn_record(t, synced_at=synced_at) for t in raw_tokens]
    transformed_audit = [
        transform_organization_activity_record(a, synced_at=synced_at) for a in raw_audit
    ]

    return {
        "synced_at": synced_at,
        "runs": transformed_runs,
        "token_burn_metrics": transformed_tokens,
        "organization_activity": transformed_audit,
    }


def load_table_batch(
    client: bigquery.Client,
    dataset_id: str,
    table_name: str,
    records: list[dict[str, Any]],
    schema_path: Path | str,
    location: str = "US",
) -> dict[str, Any]:
    """Loads a list of records into a partitioned BigQuery table with ignore_unknown_values=True."""
    if not records:
        logger.info("No records to load into %s; skipping", table_name)
        return {"table": table_name, "rows_loaded": 0, "status": "skipped_empty"}

    schema = client.schema_from_json(str(schema_path))
    table_ref = ensure_table_exists(
        client=client,
        dataset_id=dataset_id,
        table_name=table_name,
        schema=schema,
        partition_field=PARTITION_FIELD,
        location=location,
    )

    job_config = bigquery.LoadJobConfig(
        schema=schema,
        source_format=bigquery.SourceFormat.NEWLINE_DELIMITED_JSON,
        write_disposition=bigquery.WriteDisposition.WRITE_APPEND,
        ignore_unknown_values=True,
        time_partitioning=bigquery.TimePartitioning(
            type_=bigquery.TimePartitioningType.DAY,
            field=PARTITION_FIELD,
        ),
    )

    try:
        load_job = client.load_table_from_json(
            records,
            table_ref,
            job_config=job_config,
        )
        load_job.result()
    except GoogleAPICallError as api_err:
        logger.error("BigQuery API call failed for %s: %s", table_name, api_err)
        raise
    except Exception as exc:
        logger.error("BigQuery load job failed for %s: %s", table_name, exc)
        raise

    logger.info("Successfully loaded %d rows into %s.%s", len(records), dataset_id, table_name)
    return {
        "table": table_name,
        "rows_loaded": len(records),
        "job_id": getattr(load_job, "job_id", "completed"),
        "status": "success",
    }


@activity.defn(name="load_bigquery_tables_activity")
async def load_bigquery_tables_activity(
    payload: dict[str, Any],
) -> dict[str, Any]:
    """Loads all transformed records into target BigQuery tables."""
    dataset_id = payload.get("dataset_id") or getattr(
        settings, "BIGQUERY_DATASET_ID", "devorbyx_analytics"
    )
    project_id = payload.get("project_id") or getattr(settings, "BIGQUERY_PROJECT_ID", None)
    location = payload.get("location") or getattr(settings, "BIGQUERY_LOCATION", "US")

    client = get_bigquery_client(project_id=project_id)

    results: dict[str, Any] = {}
    table_mappings = [
        (RUNS_ANALYTICS_TABLE, payload.get("runs", []), "runs_analytics.json"),
        (TOKEN_BURN_TABLE, payload.get("token_burn_metrics", []), "token_burn_metrics.json"),
        (
            ORGANIZATION_ACTIVITY_TABLE,
            payload.get("organization_activity", []),
            "organization_activity.json",
        ),
    ]

    for table_name, rows, schema_file in table_mappings:
        schema_path = _resolve_schema_path(schema_file)
        res = load_table_batch(
            client=client,
            dataset_id=dataset_id,
            table_name=table_name,
            records=rows,
            schema_path=schema_path,
            location=location,
        )
        results[table_name] = res
        activity.heartbeat()

    # Automatically ensure pre-aggregated Looker Studio views exist
    if payload.get("deploy_views", True):
        try:
            views_res = deploy_bigquery_views(client=client, dataset_id=dataset_id)
            results["views"] = views_res
        except Exception as view_err:
            logger.warning("Auto-deploying BigQuery views caught: %s", view_err)

    return results


__all__ = [
    "ALL_BIGQUERY_VIEWS",
    "ORGANIZATION_ACTIVITY_TABLE",
    "PARTITION_FIELD",
    "RUNS_ANALYTICS_TABLE",
    "TOKEN_BURN_TABLE",
    "VIEW_DAILY_TOKEN_BURN",
    "VIEW_PLATFORM_ERROR_RATES",
    "VIEW_RUN_LATENCY_PERCENTILES",
    "_resolve_schema_path",
    "_resolve_view_path",
    "deploy_bigquery_views",
    "ensure_table_exists",
    "ensure_view_exists",
    "extract_bigquery_deltas_activity",
    "get_bigquery_client",
    "load_bigquery_tables_activity",
    "load_table_batch",
    "transform_bigquery_deltas_activity",
    "transform_organization_activity_record",
    "transform_run_record",
    "transform_token_burn_record",
]
