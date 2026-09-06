# Looker Studio Internal Operational & Financial Dashboards

This directory contains the standardized configuration and access control policies for DevOrbit's internal business intelligence (BI) dashboards in **Looker Studio**, powered by the **Google BigQuery** data warehouse established in Task 189.

---

## 1. Overview & Architecture

DevOrbit uses cloud-hosted BI dashboards in Looker Studio for real-time visibility into:

- **Token Burn Rates**: Model usage, prompt vs. completion tokens, and tier distribution.
- **Workflow Latency**: Temporal workflow execution durations (p50, p90, p99).
- **Platform Health**: Run failures, Gate A/B auto-rejections, and budget-exhaustion halts.
- **Financial Performance**: Macro cost accrual, tier-based MRR estimation, and budget caps.

```
PostgreSQL (RDS/Cloud SQL)
   │
   ▼  (Hourly Temporal BigQuerySyncWorkflow)
BigQuery Partitioned Tables (`runs_analytics`, `token_burn_metrics`, `organization_activity`)
   │
   ▼  (Pre-Aggregated & Cost-Optimized SQL Views)
BigQuery Views (`v_daily_token_burn`, `v_run_latency_percentiles`, `v_platform_error_rates`)
   │
   ▼  (Native BigQuery Connector with 1-Hour Caching & BI Engine)
Looker Studio Dashboard (3 Standard Pages: Executive, Latency, Cost)
   │
   ▼  (Google Workspace IAM Restricted to Internal Team Domains)
Internal Stakeholders (Engineering, Product, Finance)
```

---

## 2. Core Dashboard Pages

The report template (`report_template.json`) defines three dedicated operational views:

### Page 1: Executive Summary

- **Target Audience**: Leadership, VP of Engineering, Finance Directors.
- **Key Metrics**:
  - **Estimated Monthly Recurring Revenue (MRR)**: Real-time calculation based on active Pro ($20/mo) and Enterprise tier organizations.
  - **Total Active Organizations**: 30-day trailing distinct active tenants.
  - **Macro Token Consumption (M Tokens)**: Volume of tokens burned across all models.
  - **Total LLM Platform Spend**: Aggregated USD cost accrual.
- **Visualizations**:
  - Stacked Bar Chart: Daily macro token burn broken down by tier (`free`, `pro`, `enterprise`).
  - Line Chart: Active organization daily growth trend.
  - Donut Chart: Platform cost allocation across subscription tiers.

### Page 2: Infrastructure & Latency

- **Target Audience**: Core Engineering, SRE, Platform Architecture.
- **Key Metrics**:
  - **p50 Latency (s)**: Median workflow execution duration.
  - **p90 Latency (s)**: 90th-percentile execution duration.
  - **p99 Latency (s)**: 99th-percentile long-tail latency (SLA target: $\le 300\text{s}$, critical alert: $>600\text{s}$).
  - **Platform Error Rate (%)**: Cumulative failure and halt rate.
- **Visualizations**:
  - Multi-line Trend: Daily p50, p90, and p99 workflow latencies over time.
  - Column Chart: Successful runs vs. failure counts vs. budget-exhaustion halts.
  - Breakdown Table: Categorization of errors (Gate A `auto_rejected`, `test_failed`, `paused_budget_exceeded`, `paused_rogue_agent_rollback`).

### Page 3: Cost & Token Burn

- **Target Audience**: FinOps, Engineering Leads, Product Managers.
- **Key Metrics**:
  - **30-Day Cumulative LLM Spend ($)**.
  - **Daily Prompt & Completion Token Volumes**.
  - **Budget-Exhaustion Halt Counts**.
- **Visualizations**:
  - Line Chart with Reference Lines: Daily LLM expenditure tracked against API budget caps ($50 Free cap, $500 Enterprise soft cap, $1000 platform hard cap).
  - Stacked Area Chart: Prompt tokens vs. completion tokens ratio over time.
  - Heatmap Table: Token burn, cost per run, and active orgs matrix by subscription tier.

---

## 3. Data Governance & Security Constraints

1. **Internal Data Segregation**:
   - Dashboards strictly aggregate telemetry across all tenants anonymously or globally.
   - **Customer Code Protection**: Raw customer code diffs, prompts, commit contents, or proprietary repository paths are **never** selected or exposed in any Looker Studio datasource or SQL view schema.
2. **Access Control & IAM (`iam_policy.json`)**:
   - Looker Studio report sharing is restricted exclusively to authorized Google Workspace domains (`@devorbit.ai`, `@devorbyx.com`).
   - Public link sharing and external domain sharing are disabled via Google Workspace Admin policy.
   - Viewer access is granted to internal functional groups:
     - `engineering-team@devorbit.ai`
     - `product-team@devorbit.ai`
     - `finance-ops@devorbit.ai`
   - BigQuery IAM permissions grant `roles/bigquery.dataViewer` **only** on the `v_*` aggregated views, preventing direct scans of raw audit or run tables.

---

## 4. Query Cost Controls & Performance

To prevent unexpected Google Cloud billing spikes and Looker Studio query timeouts:

- **Pre-Aggregated Views**: Looker Studio never queries raw event logs (`agent_event_logs`). It only queries the pre-aggregated views (`v_daily_token_burn`, `v_run_latency_percentiles`, `v_platform_error_rates`).
- **Partition Pruning**: Underlying tables are partitioned by `created_at` (DAY). The views filter and group by `DATE(created_at)`.
- **Zero-Fill Logic**: All views use `GENERATE_DATE_ARRAY` to cleanly fill missing dates with `0` / `0.0`, ensuring time-series line charts in Looker Studio do not break or produce gaps.
- **Data Freshness & Caching**: Looker Studio data source cache is configured to 1 hour, aligning with the hourly cadence of `BigQuerySyncWorkflow`.
