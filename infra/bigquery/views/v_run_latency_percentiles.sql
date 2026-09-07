-- =============================================================================
-- View: v_run_latency_percentiles
-- Dataset: devorbyx_analytics
-- Description: Calculates daily p50, p90, and p99 execution duration percentiles
--              for Temporal workflows. Pre-aggregated to ensure fast, low-cost
--              Looker Studio charting. Fills missing dates cleanly with zeroes.
-- Security: Internal operational telemetry; proprietary customer repositories
--           and code snippets are excluded.
-- =============================================================================

WITH workflow_durations AS (
  -- Compute workflow execution duration in milliseconds and seconds.
  -- Filters for active Temporal executions with valid duration timestamps.
  SELECT
    DATE(created_at) AS run_date,
    TIMESTAMP_DIFF(updated_at, created_at, MILLISECOND) AS duration_ms,
    TIMESTAMP_DIFF(updated_at, created_at, MILLISECOND) / 1000.0 AS duration_seconds
  FROM `devorbyx_analytics.runs_analytics`
  WHERE temporal_workflow_id IS NOT NULL
    AND updated_at IS NOT NULL
    AND updated_at >= created_at
),

daily_latency AS (
  -- Compute percentiles and summary statistics per day using BigQuery APPROX_QUANTILES.
  SELECT
    run_date,
    COUNT(1) AS total_runs,
    APPROX_QUANTILES(duration_seconds, 100)[OFFSET(50)] AS p50_duration_seconds,
    APPROX_QUANTILES(duration_seconds, 100)[OFFSET(90)] AS p90_duration_seconds,
    APPROX_QUANTILES(duration_seconds, 100)[OFFSET(99)] AS p99_duration_seconds,
    AVG(duration_seconds) AS avg_duration_seconds,
    MIN(duration_seconds) AS min_duration_seconds,
    MAX(duration_seconds) AS max_duration_seconds,
    APPROX_QUANTILES(duration_ms, 100)[OFFSET(50)] AS p50_duration_ms,
    APPROX_QUANTILES(duration_ms, 100)[OFFSET(90)] AS p90_duration_ms,
    APPROX_QUANTILES(duration_ms, 100)[OFFSET(99)] AS p99_duration_ms
  FROM workflow_durations
  GROUP BY run_date
),

date_bounds AS (
  -- Find dataset min/max dates or fallback to CURRENT_DATE() if empty.
  SELECT
    COALESCE(MIN(run_date), CURRENT_DATE()) AS min_date,
    COALESCE(MAX(run_date), CURRENT_DATE()) AS max_date
  FROM daily_latency
),

calendar AS (
  -- Generate continuous date series so Looker Studio line charts don't break or skip days.
  SELECT calendar_date
  FROM date_bounds,
  UNNEST(GENERATE_DATE_ARRAY(min_date, max_date, INTERVAL 1 DAY)) AS calendar_date
)

SELECT
  c.calendar_date AS `date`,
  CAST(COALESCE(l.total_runs, 0) AS INT64) AS total_runs,
  ROUND(CAST(COALESCE(l.p50_duration_seconds, 0.0) AS FLOAT64), 3) AS p50_duration_seconds,
  ROUND(CAST(COALESCE(l.p90_duration_seconds, 0.0) AS FLOAT64), 3) AS p90_duration_seconds,
  ROUND(CAST(COALESCE(l.p99_duration_seconds, 0.0) AS FLOAT64), 3) AS p99_duration_seconds,
  ROUND(CAST(COALESCE(l.avg_duration_seconds, 0.0) AS FLOAT64), 3) AS avg_duration_seconds,
  ROUND(CAST(COALESCE(l.min_duration_seconds, 0.0) AS FLOAT64), 3) AS min_duration_seconds,
  ROUND(CAST(COALESCE(l.max_duration_seconds, 0.0) AS FLOAT64), 3) AS max_duration_seconds,
  ROUND(CAST(COALESCE(l.p50_duration_ms, 0.0) AS FLOAT64), 1) AS p50_duration_ms,
  ROUND(CAST(COALESCE(l.p90_duration_ms, 0.0) AS FLOAT64), 1) AS p90_duration_ms,
  ROUND(CAST(COALESCE(l.p99_duration_ms, 0.0) AS FLOAT64), 1) AS p99_duration_ms
FROM calendar c
LEFT JOIN daily_latency l ON c.calendar_date = l.run_date
ORDER BY `date` ASC;
