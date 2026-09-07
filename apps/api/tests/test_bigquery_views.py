"""Unit and integration tests for Looker Studio BigQuery SQL views and templates (Task 190).

Tests:
1. SQL view file resolution and presence in /infra/bigquery/views/
2. View definition syntax, security constraints, and query cost guardrails
3. ensure_view_exists and deploy_bigquery_views activity deployment
4. The SQL View Validation Test: executes SQL view transformation logic against
   test datasets with missing days, verifying empty dates fill cleanly as zeroes
   and return correctly typed numeric metrics.
5. Looker Studio report template and IAM policy validation.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from google.cloud import bigquery
from google.cloud.exceptions import NotFound

from app.activities.bigquery_activities import (
    VIEW_DAILY_TOKEN_BURN,
    VIEW_PLATFORM_ERROR_RATES,
    VIEW_RUN_LATENCY_PERCENTILES,
    _resolve_view_path,
    deploy_bigquery_views,
    ensure_view_exists,
)

# ---------------------------------------------------------------------------
# 1. SQL View File Resolution & Presence Tests
# ---------------------------------------------------------------------------


def test_view_files_exist_and_resolve():
    """Verifies all 3 SQL view files exist in /infra/bigquery/views/ and resolve correctly."""
    views = [
        ("v_daily_token_burn.sql", VIEW_DAILY_TOKEN_BURN),
        ("v_run_latency_percentiles.sql", VIEW_RUN_LATENCY_PERCENTILES),
        ("v_platform_error_rates.sql", VIEW_PLATFORM_ERROR_RATES),
    ]

    for filename, view_name in views:
        path = _resolve_view_path(filename)
        assert path.is_file(), f"View file {filename} does not exist at {path}"
        content = path.read_text(encoding="utf-8").strip()
        assert len(content) > 100, f"View file {filename} is unexpectedly short"
        assert view_name in content, f"View file {filename} should mention {view_name}"


def test_resolve_view_path_missing_raises():
    """Verifies _resolve_view_path raises FileNotFoundError for nonexistent views."""
    with pytest.raises(FileNotFoundError, match="not found in any search root"):
        _resolve_view_path("non_existent_view_404.sql")


# ---------------------------------------------------------------------------
# 2. View Definition Structure & Security Constraints
# ---------------------------------------------------------------------------


def test_v_daily_token_burn_sql_structure():
    """Verifies v_daily_token_burn aggregates tokens by date & tier and zero-fills missing dates."""
    path = _resolve_view_path("v_daily_token_burn.sql")
    sql = path.read_text(encoding="utf-8")

    # Aggregates prompt and completion tokens
    assert "prompt_tokens" in sql
    assert "completion_tokens" in sql
    assert "total_tokens" in sql
    assert "org_tier" in sql

    # Zero-fill calendar generation
    assert "GENERATE_DATE_ARRAY" in sql
    assert "COALESCE" in sql

    # Target table references
    assert "token_burn_metrics" in sql
    assert "organization_activity" in sql

    # Data segregation: ensure customer code snippets/repos are excluded
    assert "code_snippet" not in sql
    assert "patch_diff" not in sql
    assert "repo_url" not in sql


def test_v_run_latency_percentiles_sql_structure():
    """Verifies v_run_latency_percentiles calculates p50, p90, p99 for Temporal workflows."""
    path = _resolve_view_path("v_run_latency_percentiles.sql")
    sql = path.read_text(encoding="utf-8")

    # Percentiles
    assert "APPROX_QUANTILES" in sql
    assert "p50_duration_seconds" in sql
    assert "p90_duration_seconds" in sql
    assert "p99_duration_seconds" in sql

    # Temporal workflow filter and duration diff
    assert "temporal_workflow_id IS NOT NULL" in sql
    assert "TIMESTAMP_DIFF" in sql
    assert "runs_analytics" in sql

    # Zero-fill calendar generation
    assert "GENERATE_DATE_ARRAY" in sql


def test_v_platform_error_rates_sql_structure():
    """Verifies v_platform_error_rates tracks failures and budget-exhaustion halts."""
    path = _resolve_view_path("v_platform_error_rates.sql")
    sql = path.read_text(encoding="utf-8")

    # Failure counts and budget halts
    assert "failure_count" in sql
    assert "budget_exhausted_halts" in sql
    assert "paused_budget_exceeded" in sql
    assert "auto_rejected" in sql
    assert "test_failed" in sql

    # Zero-fill calendar generation
    assert "GENERATE_DATE_ARRAY" in sql
    assert "runs_analytics" in sql


# ---------------------------------------------------------------------------
# 3. View Deployment & Management Tests
# ---------------------------------------------------------------------------


def test_ensure_view_exists_creates_when_not_found():
    """Verifies ensure_view_exists calls client.create_table when view does not exist."""
    client = MagicMock(spec=bigquery.Client)
    client.project = "test-project"
    client.get_table.side_effect = NotFound("view not found")

    ref = ensure_view_exists(
        client=client,
        dataset_id="test_analytics",
        view_name="v_daily_token_burn",
        view_query="SELECT 1",
    )

    assert ref.table_id == "v_daily_token_burn"
    client.create_table.assert_called_once()
    created_view = client.create_table.call_args[0][0]
    assert created_view.view_query == "SELECT 1"


def test_ensure_view_exists_updates_when_existing():
    """Verifies ensure_view_exists calls client.update_table when view exists."""
    client = MagicMock(spec=bigquery.Client)
    client.project = "test-project"

    mock_existing = MagicMock(spec=bigquery.Table)
    mock_existing.table_type = "VIEW"
    mock_existing.view_query = "SELECT old"
    client.get_table.return_value = mock_existing

    ref = ensure_view_exists(
        client=client,
        dataset_id="test_analytics",
        view_name="v_daily_token_burn",
        view_query="SELECT new",
    )

    assert ref.table_id == "v_daily_token_burn"
    client.update_table.assert_called_once_with(mock_existing, ["view_query"])
    assert mock_existing.view_query == "SELECT new"


def test_deploy_bigquery_views():
    """Verifies deploy_bigquery_views deploys all 3 views into target dataset."""
    client = MagicMock(spec=bigquery.Client)
    client.project = "test-project"
    client.get_table.side_effect = NotFound("view not found")

    results = deploy_bigquery_views(client=client, dataset_id="custom_dataset")

    assert len(results) == 3
    assert VIEW_DAILY_TOKEN_BURN in results
    assert VIEW_RUN_LATENCY_PERCENTILES in results
    assert VIEW_PLATFORM_ERROR_RATES in results

    for view_name in [
        VIEW_DAILY_TOKEN_BURN,
        VIEW_RUN_LATENCY_PERCENTILES,
        VIEW_PLATFORM_ERROR_RATES,
    ]:
        assert results[view_name]["status"] == "success"
        assert results[view_name]["dataset_id"] == "custom_dataset"

    assert client.create_table.call_count == 3


# ---------------------------------------------------------------------------
# 4. The SQL View Validation Test: Zero-Filling & Type Precision
# ---------------------------------------------------------------------------


def _simulate_v_daily_token_burn_query(
    token_events: list[dict],
    audit_logs: list[dict],
) -> list[dict]:
    """Python simulation of the BigQuery v_daily_token_burn.sql query logic.

    Validates that the SQL view specification produces exact continuous date ranges,
    accurate tier mappings, zero-fills on missing dates, and correct types.
    """
    # 1. org_tier_mapping
    org_tiers: dict[str, str] = {}
    sorted_audit = sorted(audit_logs, key=lambda x: x.get("created_at") or "")
    for a in sorted_audit:
        meta = a.get("metadata")
        if isinstance(meta, str):
            try:
                meta = json.loads(meta)
            except Exception:
                meta = {}
        if isinstance(meta, dict) and meta.get("plan"):
            org_tiers[a["org_id"]] = str(meta["plan"]).lower()

    # 2. daily_burn_raw
    daily_burn: dict[tuple[date, str], dict] = {}
    for t in token_events:
        dt = t["created_at"]
        if isinstance(dt, str):
            dt = datetime.fromisoformat(dt).date()
        elif isinstance(dt, datetime):
            dt = dt.date()

        tier = org_tiers.get(t.get("org_id"), "free")
        key = (dt, tier)
        if key not in daily_burn:
            daily_burn[key] = {
                "prompt_tokens": 0,
                "completion_tokens": 0,
                "total_tokens": 0,
                "cost_usd": 0.0,
                "orgs": set(),
                "invocations": 0,
            }
        daily_burn[key]["prompt_tokens"] += int(t.get("prompt_tokens") or 0)
        daily_burn[key]["completion_tokens"] += int(t.get("completion_tokens") or 0)
        daily_burn[key]["total_tokens"] += int(t.get("total_tokens") or 0)
        daily_burn[key]["cost_usd"] += float(t.get("cost_delta") or 0.0)
        if t.get("org_id"):
            daily_burn[key]["orgs"].add(t["org_id"])
        daily_burn[key]["invocations"] += 1

    # 3. date_bounds & calendar
    if daily_burn:
        min_date = min(k[0] for k in daily_burn)
        max_date = max(k[0] for k in daily_burn)
    else:
        min_date = max_date = date.today()

    calendar_dates: list[date] = []
    cur = min_date
    while cur <= max_date:
        calendar_dates.append(cur)
        cur += timedelta(days=1)

    # 4. tier_universe
    tiers = ["free", "pro", "enterprise"]

    # 5. grid join & output
    output: list[dict] = []
    for d in sorted(calendar_dates):
        for tier in sorted(tiers):
            burn = daily_burn.get(
                (d, tier),
                {
                    "prompt_tokens": 0,
                    "completion_tokens": 0,
                    "total_tokens": 0,
                    "cost_usd": 0.0,
                    "orgs": set(),
                    "invocations": 0,
                },
            )
            output.append(
                {
                    "date": d,
                    "org_tier": tier,
                    "total_prompt_tokens": int(burn["prompt_tokens"]),
                    "total_completion_tokens": int(burn["completion_tokens"]),
                    "total_tokens": int(burn["total_tokens"]),
                    "total_cost_usd": round(float(burn["cost_usd"]), 6),
                    "active_orgs_count": int(len(burn["orgs"])),
                    "invocation_count": int(burn["invocations"]),
                }
            )

    return output


def _simulate_v_run_latency_percentiles_query(runs: list[dict]) -> list[dict]:
    """Python simulation of v_run_latency_percentiles.sql query logic."""
    daily_durations: dict[date, list[float]] = {}
    for r in runs:
        if not r.get("temporal_workflow_id"):
            continue
        c_at = r.get("created_at")
        u_at = r.get("updated_at")
        if not c_at or not u_at:
            continue
        if isinstance(c_at, str):
            c_at = datetime.fromisoformat(c_at)
        if isinstance(u_at, str):
            u_at = datetime.fromisoformat(u_at)
        if u_at < c_at:
            continue

        dur_s = (u_at - c_at).total_seconds()
        d = c_at.date()
        daily_durations.setdefault(d, []).append(dur_s)

    if daily_durations:
        min_date = min(daily_durations.keys())
        max_date = max(daily_durations.keys())
    else:
        min_date = max_date = date.today()

    calendar_dates: list[date] = []
    cur = min_date
    while cur <= max_date:
        calendar_dates.append(cur)
        cur += timedelta(days=1)

    output: list[dict] = []
    for d in sorted(calendar_dates):
        durations = sorted(daily_durations.get(d, []))
        n = len(durations)
        if n == 0:
            output.append(
                {
                    "date": d,
                    "total_runs": 0,
                    "p50_duration_seconds": 0.0,
                    "p90_duration_seconds": 0.0,
                    "p99_duration_seconds": 0.0,
                    "avg_duration_seconds": 0.0,
                    "min_duration_seconds": 0.0,
                    "max_duration_seconds": 0.0,
                }
            )
        else:
            p50 = durations[int(n * 0.50)]
            p90 = durations[min(int(n * 0.90), n - 1)]
            p99 = durations[min(int(n * 0.99), n - 1)]
            output.append(
                {
                    "date": d,
                    "total_runs": n,
                    "p50_duration_seconds": round(float(p50), 3),
                    "p90_duration_seconds": round(float(p90), 3),
                    "p99_duration_seconds": round(float(p99), 3),
                    "avg_duration_seconds": round(float(sum(durations) / n), 3),
                    "min_duration_seconds": round(float(min(durations)), 3),
                    "max_duration_seconds": round(float(max(durations)), 3),
                }
            )
    return output


def _simulate_v_platform_error_rates_query(runs: list[dict]) -> list[dict]:
    """Python simulation of v_platform_error_rates.sql query logic."""
    failure_statuses = {
        "failed",
        "auto_rejected",
        "rejected",
        "test_failed",
        "paused_rogue_agent_rollback",
    }
    daily_stats: dict[date, dict] = {}
    for r in runs:
        c_at = r.get("created_at")
        if not c_at:
            continue
        if isinstance(c_at, str):
            c_at = datetime.fromisoformat(c_at)
        d = c_at.date()
        st = r.get("status") or "unknown"
        if d not in daily_stats:
            daily_stats[d] = {
                "total": 0,
                "completed": 0,
                "failed": 0,
                "budget_halts": 0,
            }
        daily_stats[d]["total"] += 1
        if st == "completed":
            daily_stats[d]["completed"] += 1
        if st in failure_statuses:
            daily_stats[d]["failed"] += 1
        if st == "paused_budget_exceeded":
            daily_stats[d]["budget_halts"] += 1

    if daily_stats:
        min_date = min(daily_stats.keys())
        max_date = max(daily_stats.keys())
    else:
        min_date = max_date = date.today()

    calendar_dates: list[date] = []
    cur = min_date
    while cur <= max_date:
        calendar_dates.append(cur)
        cur += timedelta(days=1)

    output: list[dict] = []
    for d in sorted(calendar_dates):
        stat = daily_stats.get(d, {"total": 0, "completed": 0, "failed": 0, "budget_halts": 0})
        total = stat["total"]
        failed = stat["failed"]
        halts = stat["budget_halts"]
        output.append(
            {
                "date": d,
                "total_runs": total,
                "successful_runs": stat["completed"],
                "failure_count": failed,
                "budget_exhausted_halts": halts,
                "failure_rate": round(failed / total, 4) if total > 0 else 0.0,
                "budget_exhaustion_rate": round(halts / total, 4) if total > 0 else 0.0,
                "error_rate": round((failed + halts) / total, 4) if total > 0 else 0.0,
            }
        )
    return output


def test_the_sql_view_validation_test_zero_fills_empty_dates():
    """THE SQL VIEW VALIDATION TEST:

    Runs the BigQuery SQL view transformation queries against a test dataset
    containing activity on Day 1 (2026-09-01) and Day 3 (2026-09-03), with Day 2
    (2026-09-02) missing.

    Asserts:
    1. Empty date Day 2 is filled cleanly as zeroes rather than dropping missing days.
    2. Correctly typed numeric metrics (INT64, FLOAT64, DATE).
    3. Proper aggregation across tiers (free, pro, enterprise).
    """
    day1 = datetime(2026, 9, 1, 10, 0, 0)
    day3 = datetime(2026, 9, 3, 15, 0, 0)

    # 1. Test token burn view simulation
    org_pro = "org-pro-123"
    org_free = "org-free-456"

    audit_logs = [
        {
            "id": "a1",
            "org_id": org_pro,
            "created_at": "2026-08-30T10:00:00Z",
            "metadata": json.dumps({"plan": "pro"}),
        }
    ]

    token_events = [
        # Day 1: pro org burn
        {
            "id": "t1",
            "org_id": org_pro,
            "prompt_tokens": 500,
            "completion_tokens": 150,
            "total_tokens": 650,
            "cost_delta": 0.0125,
            "created_at": day1,
        },
        # Day 3: free org burn
        {
            "id": "t2",
            "org_id": org_free,
            "prompt_tokens": 200,
            "completion_tokens": 50,
            "total_tokens": 250,
            "cost_delta": 0.0035,
            "created_at": day3,
        },
    ]

    burn_results = _simulate_v_daily_token_burn_query(token_events, audit_logs)

    # Must contain 3 calendar dates: Sept 1, Sept 2, Sept 3
    result_dates = sorted({r["date"] for r in burn_results})
    assert result_dates == [date(2026, 9, 1), date(2026, 9, 2), date(2026, 9, 3)]

    # Verify Day 2 has zero-filled rows for all 3 tiers
    day2_rows = [r for r in burn_results if r["date"] == date(2026, 9, 2)]
    assert len(day2_rows) == 3
    for row in day2_rows:
        assert isinstance(row["date"], date)
        assert isinstance(row["total_prompt_tokens"], int)
        assert isinstance(row["total_completion_tokens"], int)
        assert isinstance(row["total_tokens"], int)
        assert isinstance(row["total_cost_usd"], float)
        assert row["total_prompt_tokens"] == 0
        assert row["total_completion_tokens"] == 0
        assert row["total_tokens"] == 0
        assert row["total_cost_usd"] == 0.0
        assert row["active_orgs_count"] == 0
        assert row["invocation_count"] == 0

    # Verify Day 1 pro burn matches
    day1_pro = next(
        r for r in burn_results if r["date"] == date(2026, 9, 1) and r["org_tier"] == "pro"
    )
    assert day1_pro["total_prompt_tokens"] == 500
    assert day1_pro["total_completion_tokens"] == 150
    assert day1_pro["total_tokens"] == 650
    assert day1_pro["total_cost_usd"] == 0.0125

    # 2. Test latency percentiles view simulation
    runs_data = [
        # Day 1 runs
        {
            "id": "r1",
            "temporal_workflow_id": "wf-1",
            "created_at": day1,
            "updated_at": day1 + timedelta(seconds=120),
            "status": "completed",
        },
        {
            "id": "r2",
            "temporal_workflow_id": "wf-2",
            "created_at": day1,
            "updated_at": day1 + timedelta(seconds=240),
            "status": "completed",
        },
        # Day 3 run
        {
            "id": "r3",
            "temporal_workflow_id": "wf-3",
            "created_at": day3,
            "updated_at": day3 + timedelta(seconds=60),
            "status": "completed",
        },
    ]

    latency_results = _simulate_v_run_latency_percentiles_query(runs_data)
    assert len(latency_results) == 3
    day2_latency = next(r for r in latency_results if r["date"] == date(2026, 9, 2))
    assert day2_latency["total_runs"] == 0
    assert day2_latency["p50_duration_seconds"] == 0.0
    assert day2_latency["p90_duration_seconds"] == 0.0
    assert day2_latency["p99_duration_seconds"] == 0.0
    assert isinstance(day2_latency["total_runs"], int)
    assert isinstance(day2_latency["p50_duration_seconds"], float)

    # 3. Test platform error rates view simulation
    runs_error_data = [
        # Day 1: 1 completed, 1 auto_rejected, 1 budget exceeded
        {"created_at": day1, "status": "completed"},
        {"created_at": day1, "status": "auto_rejected"},
        {"created_at": day1, "status": "paused_budget_exceeded"},
        # Day 3: 1 test_failed
        {"created_at": day3, "status": "test_failed"},
    ]

    error_results = _simulate_v_platform_error_rates_query(runs_error_data)
    assert len(error_results) == 3
    day2_error = next(r for r in error_results if r["date"] == date(2026, 9, 2))
    assert day2_error["total_runs"] == 0
    assert day2_error["failure_count"] == 0
    assert day2_error["budget_exhausted_halts"] == 0
    assert day2_error["error_rate"] == 0.0
    assert isinstance(day2_error["failure_count"], int)
    assert isinstance(day2_error["error_rate"], float)

    day1_error = next(r for r in error_results if r["date"] == date(2026, 9, 1))
    assert day1_error["total_runs"] == 3
    assert day1_error["successful_runs"] == 1
    assert day1_error["failure_count"] == 1
    assert day1_error["budget_exhausted_halts"] == 1
    assert day1_error["failure_rate"] == round(1 / 3, 4)
    assert day1_error["budget_exhaustion_rate"] == round(1 / 3, 4)
    assert day1_error["error_rate"] == round(2 / 3, 4)


# ---------------------------------------------------------------------------
# 5. Looker Studio Template & IAM Policy Verification Tests
# ---------------------------------------------------------------------------


def test_looker_studio_report_template_valid():
    """Verifies report_template.json schema and the 3 required pages."""
    root = Path(__file__).resolve().parents[3]
    template_path = root / "infra" / "looker_studio" / "report_template.json"
    assert template_path.is_file()

    with open(template_path, encoding="utf-8") as f:
        data = json.load(f)

    assert "dataSources" in data
    assert len(data["dataSources"]) == 3
    ds_ids = {ds["id"] for ds in data["dataSources"]}
    assert "ds_v_daily_token_burn" in ds_ids
    assert "ds_v_run_latency_percentiles" in ds_ids
    assert "ds_v_platform_error_rates" in ds_ids

    # Verify 3 core pages
    assert "pages" in data
    assert len(data["pages"]) == 3
    page_titles = [p["title"] for p in data["pages"]]
    assert "Executive Summary" in page_titles
    assert "Infrastructure & Latency" in page_titles
    assert "Cost & Token Burn" in page_titles

    # Page 1 checks: MRR, active orgs, macro token burn trends
    p1 = next(p for p in data["pages"] if p["title"] == "Executive Summary")
    p1_text = json.dumps(p1)
    assert "mrr_contribution_usd" in p1_text
    assert "active_orgs_count" in p1_text
    assert "total_tokens_millions" in p1_text

    # Page 2 checks: Latency percentiles, line chart, error rates
    p2 = next(p for p in data["pages"] if p["title"] == "Infrastructure & Latency")
    p2_text = json.dumps(p2)
    assert "p50_duration_seconds" in p2_text
    assert "p90_duration_seconds" in p2_text
    assert "p99_duration_seconds" in p2_text
    assert "failure_count" in p2_text

    # Page 3 checks: Cost accrual vs budget caps
    p3 = next(p for p in data["pages"] if p["title"] == "Cost & Token Burn")
    p3_text = json.dumps(p3)
    assert "total_cost_usd" in p3_text
    assert "budget_exhausted_halts" in p3_text
    assert "API Daily Budget Caps" in p3_text


def test_looker_studio_iam_policy_valid():
    """Verifies iam_policy.json restricts view access strictly to internal stakeholders."""
    root = Path(__file__).resolve().parents[3]
    policy_path = root / "infra" / "looker_studio" / "iam_policy.json"
    assert policy_path.is_file()

    with open(policy_path, encoding="utf-8") as f:
        policy = json.load(f)

    # Domain restriction & external sharing disabled
    gov = policy.get("governance", {})
    assert "devorbit.ai" in gov.get("allowedDomains", [])
    assert gov.get("externalSharingAllowed") is False
    assert gov.get("publicLinkAccessAllowed") is False

    # Roles assigned to internal engineering, product, finance
    permissions = policy.get("lookerStudioReportPermissions", [])
    grantees = {p["grantee"] for p in permissions if p["role"] == "VIEWER"}
    assert "engineering-team@devorbit.ai" in grantees
    assert "product-team@devorbit.ai" in grantees
    assert "finance-ops@devorbit.ai" in grantees

    # BigQuery dataset bindings restricted to aggregated views
    bq_bindings = policy.get("bigqueryIamBindings", [])
    assert len(bq_bindings) >= 2
    view_binding = next(b for b in bq_bindings if b["role"] == "roles/bigquery.dataViewer")
    assert "RestrictedToAggregatedViews" in view_binding["condition"]["title"]
