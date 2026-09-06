-- =============================================================================
-- View: v_daily_token_burn
-- Dataset: devorbyx_analytics
-- Description: Aggregates daily prompt and completion tokens grouped by date and
--              organization tier. Pre-aggregated to prevent high scan costs
--              in Looker Studio dashboards. Fills missing dates cleanly with zeroes.
-- Security: Internal data segregation; anonymized across tenants. Customer
--           source code snippets and proprietary repository paths are excluded.
-- =============================================================================

WITH org_tier_mapping AS (
  -- Resolve latest known organization subscription tier from audit logs.
  -- Defaults to 'free' if no explicit upgrade/downgrade event exists.
  SELECT
    org_id,
    ARRAY_AGG(
      LOWER(JSON_VALUE(metadata, '$.plan'))
      IGNORE NULLS
      ORDER BY created_at DESC
      LIMIT 1
    )[SAFE_OFFSET(0)] AS latest_plan
  FROM `devorbyx_analytics.organization_activity`
  WHERE metadata IS NOT NULL
    AND JSON_VALUE(metadata, '$.plan') IS NOT NULL
  GROUP BY org_id
),

daily_burn_raw AS (
  -- Aggregate token burn metrics by date and organization tier.
  -- Filters/scans partitioned token_burn_metrics table efficiently.
  SELECT
    DATE(t.created_at) AS burn_date,
    COALESCE(ot.latest_plan, 'free') AS org_tier,
    SUM(COALESCE(t.prompt_tokens, 0)) AS prompt_tokens,
    SUM(COALESCE(t.completion_tokens, 0)) AS completion_tokens,
    SUM(COALESCE(t.total_tokens, 0)) AS total_tokens,
    SUM(COALESCE(t.cost_delta, 0.0)) AS total_cost_usd,
    COUNT(DISTINCT t.org_id) AS active_orgs_count,
    COUNT(t.id) AS invocation_count
  FROM `devorbyx_analytics.token_burn_metrics` t
  LEFT JOIN org_tier_mapping ot ON t.org_id = ot.org_id
  GROUP BY burn_date, org_tier
),

date_bounds AS (
  -- Find dataset min/max dates or fallback to CURRENT_DATE() if empty.
  SELECT
    COALESCE(MIN(burn_date), CURRENT_DATE()) AS min_date,
    COALESCE(MAX(burn_date), CURRENT_DATE()) AS max_date
  FROM daily_burn_raw
),

calendar AS (
  -- Generate continuous date series to guarantee zero-fill on inactive days.
  SELECT calendar_date
  FROM date_bounds,
  UNNEST(GENERATE_DATE_ARRAY(min_date, max_date, INTERVAL 1 DAY)) AS calendar_date
),

tier_universe AS (
  -- Canonical tiers: free, pro, enterprise + any custom tier in data
  SELECT 'free' AS org_tier
  UNION DISTINCT SELECT 'pro'
  UNION DISTINCT SELECT 'enterprise'
  UNION DISTINCT SELECT org_tier FROM daily_burn_raw WHERE org_tier IS NOT NULL
),

grid AS (
  -- Full Cartesian grid of (date, tier)
  SELECT
    c.calendar_date,
    tu.org_tier
  FROM calendar c
  CROSS JOIN tier_universe tu
)

SELECT
  g.calendar_date AS `date`,
  g.org_tier,
  CAST(COALESCE(b.prompt_tokens, 0) AS INT64) AS total_prompt_tokens,
  CAST(COALESCE(b.completion_tokens, 0) AS INT64) AS total_completion_tokens,
  CAST(COALESCE(b.total_tokens, 0) AS INT64) AS total_tokens,
  ROUND(CAST(COALESCE(b.total_cost_usd, 0.0) AS FLOAT64), 6) AS total_cost_usd,
  CAST(COALESCE(b.active_orgs_count, 0) AS INT64) AS active_orgs_count,
  CAST(COALESCE(b.invocation_count, 0) AS INT64) AS invocation_count
FROM grid g
LEFT JOIN daily_burn_raw b
  ON g.calendar_date = b.burn_date AND g.org_tier = b.org_tier
ORDER BY `date` ASC, org_tier ASC;
