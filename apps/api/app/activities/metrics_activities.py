"""Temporal Activities for repository analytics aggregation (Epic 8, Task 3).

Trusted background workflows call these activities once per run to snapshot
per-repo AI review/guardrail activity for the previous full UTC day into the
`repo_metrics` table. Every active repo gets exactly one row per run
(zero-activity repos included); re-runs are idempotent via UPSERT.
"""

import logging
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

from temporalio import activity

from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid

logger = logging.getLogger("devorbyx.activities.metrics")


def previous_utc_day(now: datetime | None = None) -> datetime:
    """UTC-midnight of the previous full UTC day.

    Shared with the orchestrating workflow so the `repo_metrics.date` column
    and the aggregation window always agree.
    """
    ref = now or datetime.now(UTC)
    start_of_today = ref.replace(hour=0, minute=0, second=0, microsecond=0)
    return start_of_today - timedelta(days=1)


def _compute_row(
    date: datetime, pr_total: int, pr_approved: int, violations: int, critical: int
) -> dict[str, Any]:
    """Pure metric math for one repo-day; division-by-zero safe."""
    rate = round(pr_approved / pr_total * 100, 2) if pr_total else 0.0
    return {
        "date": date,
        "total_pr_reviews": int(pr_total),
        "approved_prs": int(pr_approved),
        "ai_approval_rate": rate,
        "total_guardrail_violations": int(violations),
        "critical_violations": int(critical),
    }


@activity.defn(name="fetch_active_repo_ids_activity")
async def fetch_active_repo_ids_activity() -> list[str]:
    """Returns the ids of all active repos (one metrics row each per run)."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch("SELECT id FROM repos WHERE is_active")
    return [str(row["id"]) for row in rows]


# Strict previous-full-UTC-day window, evaluated server-side so a run that
# spans midnight still aggregates exactly one coherent window per query.
_WINDOW_SQL = """
            AND created_at >= date_trunc('day', now() - interval '1 day')
            AND created_at < date_trunc('day', now())"""


@activity.defn(name="calculate_repo_metrics_activity")
async def calculate_repo_metrics_activity(repo_id: str) -> dict[str, Any]:
    """Aggregates one repo's previous-UTC-day AI review + guardrail activity."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        pr_row = await conn.fetchrow(
            f"""
            SELECT count(*) FILTER (WHERE action_type = 'pr_review') AS pr_total,
                   count(*) FILTER (
                       WHERE action_type = 'pr_review' AND status = 'approved'
                   ) AS pr_approved
            FROM ai_actions
            WHERE repo_id = $1{_WINDOW_SQL}
            """,
            normalize_uuid(repo_id),
        )
        guard_row = await conn.fetchrow(
            f"""
            SELECT count(*) AS violations,
                   count(*) FILTER (WHERE severity = 'critical') AS critical
            FROM guardrail_logs
            WHERE repo_id = $1{_WINDOW_SQL}
            """,
            normalize_uuid(repo_id),
        )

    result = {
        "repo_id": str(repo_id),
        **_compute_row(
            date=previous_utc_day(),
            pr_total=pr_row["pr_total"],
            pr_approved=pr_row["pr_approved"],
            violations=guard_row["violations"],
            critical=guard_row["critical"],
        ),
    }
    logger.info(
        "Calculated repo metrics for repo=%s: %d reviews (%.2f%% approved), "
        "%d violation(s), %d critical",
        repo_id,
        result["total_pr_reviews"],
        result["ai_approval_rate"],
        result["total_guardrail_violations"],
        result["critical_violations"],
    )
    return result


_UPSERT_SQL = """
INSERT INTO repo_metrics (
    repo_id, date, total_pr_reviews, approved_prs, ai_approval_rate,
    total_guardrail_violations, critical_violations
) VALUES ($1::uuid, $2, $3, $4, $5, $6, $7)
ON CONFLICT (repo_id, date) DO UPDATE SET
    total_pr_reviews = EXCLUDED.total_pr_reviews,
    approved_prs = EXCLUDED.approved_prs,
    ai_approval_rate = EXCLUDED.ai_approval_rate,
    total_guardrail_violations = EXCLUDED.total_guardrail_violations,
    critical_violations = EXCLUDED.critical_violations,
    updated_at = now()
"""


@activity.defn(name="upsert_repo_metrics_activity")
async def upsert_repo_metrics_activity(rows: list[dict[str, Any]]) -> int:
    """Batch-upserts one metric row per repo; idempotent under retries.

    Args:
        rows: Dicts from calculate_repo_metrics_activity keyed by
            repo_id, date, total_pr_reviews, approved_prs, ai_approval_rate,
            total_guardrail_violations, critical_violations.

    Returns:
        Number of rows upserted.
    """
    if not rows:
        return 0

    params = [
        (
            row["repo_id"],
            row["date"],
            row["total_pr_reviews"],
            row["approved_prs"],
            # numeric(5,2): asyncpg wants Decimal, not float.
            Decimal(str(row["ai_approval_rate"])),
            row["total_guardrail_violations"],
            row["critical_violations"],
        )
        for row in rows
    ]

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        await conn.executemany(_UPSERT_SQL, params)

    logger.info("Upserted %d repo_metrics row(s)", len(params))
    return len(params)
