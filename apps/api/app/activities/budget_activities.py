"""Temporal Activities for budget period rotation (Task 110).

Resets monthly budget caps whose billing window has elapsed: current_spend
goes back to zero and period_start moves to now. Per-issue caps are not
rotated (they live for the lifetime of the issue).
"""

import logging
from typing import Any

from temporalio import activity

from app.core.database import get_db_pool

logger = logging.getLogger("devorbyx.activities.budget")

_ROTATE_SQL = """
UPDATE budget_caps
SET current_spend = 0,
    period_start = clock_timestamp(),
    updated_at = clock_timestamp()
WHERE cap_type IN ('per_repo_monthly', 'per_org_monthly')
  AND (period_start IS NULL OR period_start <= clock_timestamp() - interval '1 month')
RETURNING id
"""


@activity.defn(name="rotate_budget_periods_activity")
async def rotate_budget_periods_activity(payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """Resets spend on monthly caps whose period_start is older than one month."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(_ROTATE_SQL)

    rotated = [str(row["id"]) for row in rows]
    logger.info("Budget rotation: reset %d cap(s)", len(rotated))
    return {"status": "success", "rotated_count": len(rotated), "rotated_cap_ids": rotated}
