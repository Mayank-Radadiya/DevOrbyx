-- =============================================================================
-- View: v_platform_error_rates
-- Dataset: devorbyx_analytics
-- Description: Tracks daily failure counts and budget-exhaustion halts across
--              autonomous agent runs. Pre-aggregated for internal reliability
--              monitoring in Looker Studio. Fills missing dates cleanly with zeroes.
-- Security: Anonymized system reliability metrics; customer source code excluded.
-- =============================================================================

WITH daily_errors AS (
  -- Aggregate total runs, failures, and budget-exhaustion halts per day.
  -- Failure statuses include: auto_rejected, rejected, test_failed, paused_rogue_agent_rollback, failed.
  -- Budget halts tracked under: paused_budget_exceeded.
  SELECT
    DATE(created_at) AS error_date,
    COUNT(1) AS total_runs,
    COUNTIF(status = 'completed') AS successful_runs,
    COUNTIF(status IN ('failed', 'auto_rejected', 'rejected', 'test_failed', 'paused_rogue_agent_rollback')) AS failure_count,
    COUNTIF(status = 'paused_budget_exceeded') AS budget_exhausted_halts,
    COUNTIF(status = 'auto_rejected') AS auto_rejected_count,
    COUNTIF(status = 'rejected') AS user_rejected_count,
    COUNTIF(status = 'test_failed') AS test_failed_count,
    COUNTIF(status = 'paused_rogue_agent_rollback') AS rogue_agent_rollback_count,
    COUNTIF(status = 'cancelled') AS cancelled_count
  FROM `devorbyx_analytics.runs_analytics`
  GROUP BY error_date
),

date_bounds AS (
  -- Find dataset min/max dates or fallback to CURRENT_DATE() if empty.
  SELECT
    COALESCE(MIN(error_date), CURRENT_DATE()) AS min_date,
    COALESCE(MAX(error_date), CURRENT_DATE()) AS max_date
  FROM daily_errors
),

calendar AS (
  -- Generate continuous date series so missing dates are not dropped.
  SELECT calendar_date
  FROM date_bounds,
  UNNEST(GENERATE_DATE_ARRAY(min_date, max_date, INTERVAL 1 DAY)) AS calendar_date
)

SELECT
  c.calendar_date AS `date`,
  CAST(COALESCE(e.total_runs, 0) AS INT64) AS total_runs,
  CAST(COALESCE(e.successful_runs, 0) AS INT64) AS successful_runs,
  CAST(COALESCE(e.failure_count, 0) AS INT64) AS failure_count,
  CAST(COALESCE(e.budget_exhausted_halts, 0) AS INT64) AS budget_exhausted_halts,
  CAST(COALESCE(e.auto_rejected_count, 0) AS INT64) AS auto_rejected_count,
  CAST(COALESCE(e.user_rejected_count, 0) AS INT64) AS user_rejected_count,
  CAST(COALESCE(e.test_failed_count, 0) AS INT64) AS test_failed_count,
  CAST(COALESCE(e.rogue_agent_rollback_count, 0) AS INT64) AS rogue_agent_rollback_count,
  CAST(COALESCE(e.cancelled_count, 0) AS INT64) AS cancelled_count,
  ROUND(CAST(COALESCE(SAFE_DIVIDE(e.failure_count, e.total_runs), 0.0) AS FLOAT64), 4) AS failure_rate,
  ROUND(CAST(COALESCE(SAFE_DIVIDE(e.budget_exhausted_halts, e.total_runs), 0.0) AS FLOAT64), 4) AS budget_exhaustion_rate,
  ROUND(CAST(COALESCE(SAFE_DIVIDE(e.failure_count + e.budget_exhausted_halts, e.total_runs), 0.0) AS FLOAT64), 4) AS error_rate
FROM calendar c
LEFT JOIN daily_errors e ON c.calendar_date = e.error_date
ORDER BY `date` ASC;
