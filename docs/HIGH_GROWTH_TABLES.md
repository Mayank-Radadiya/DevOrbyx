# High-Growth Tables: Scaling, Partitioning & Autovacuum Strategy

This document details the operational strategy, capacity planning, and maintenance guidelines for high-growth tables in DevOrbit PostgreSQL: `agent_event_logs`, `run_snapshots`, and `embeddings`.

---

## 1. Table Growth Profiles & Projections

| Table              | Ingestion Cadence                                               | Avg Row Size                         | 50 Repos / Month       | 100 Repos / Month       | 500 Repos / Month         |
| ------------------ | --------------------------------------------------------------- | ------------------------------------ | ---------------------- | ----------------------- | ------------------------- |
| `agent_event_logs` | Multiple rows per LLM step per run                              | ~500 B                               | ~250,000 rows (125 MB) | ~500,000 rows (250 MB)  | ~2,500,000 rows (1.25 GB) |
| `run_snapshots`    | 1 row per agent step (prompts + RAG chunks + raw LLM responses) | ~15 KB                               | ~50,000 rows (750 MB)  | ~100,000 rows (1.5 GB)  | ~500,000 rows (7.5 GB)    |
| `embeddings`       | 1 row per chunk during repository indexing / re-indexing        | ~6.5 KB (1536-dim vector + metadata) | ~150,000 rows (975 MB) | ~300,000 rows (1.95 GB) | ~1,500,000 rows (9.75 GB) |

---

## 2. Active Mitigations (Current Architecture)

1. **Foreign Key Cascade & Set Null Management:**
   - Deleting a `run` automatically cascades to its `agent_event_logs` and `run_snapshots` rows.
   - Deleting a `repo` cascades to all `runs` and `embeddings`.
   - User account deletions perform `SET NULL` on `agent_event_logs.actor_id` to preserve operational audit logs without dangling references.

2. **Index Optimization:**
   - `agent_event_logs`: Indexed on `(run_id, timestamp)` for bounded time-series timeline streaming.
   - `run_snapshots`: Indexed on `(run_id, step_number)` for fast step debugging and snapshot playback.
   - `embeddings`: HNSW vector index (`m=24, ef_construction=128`) + composite B-Tree index on `(repo_id, chunk_type)` for scoped vector search.

---

## 3. Autovacuum Tuning (Migration 0018)

High-write and append-heavy tables suffer from dead tuple accumulation and transaction ID wraparound risks if default PostgreSQL autovacuum settings (triggering only after 20% table modifications) are kept.

Migration `0018_autovacuum_tuning.sql` configures aggressive per-table autovacuum thresholds:

```sql
ALTER TABLE agent_event_logs SET (
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_scale_factor = 0.02,
  autovacuum_vacuum_cost_delay = 10
);

ALTER TABLE run_snapshots SET (
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_scale_factor = 0.02,
  autovacuum_vacuum_cost_delay = 10
);

ALTER TABLE embeddings SET (
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_scale_factor = 0.02,
  autovacuum_vacuum_cost_delay = 10
);
```

### Rationale:

- **`autovacuum_vacuum_scale_factor = 0.05`**: Triggers vacuum after 5% table modifications instead of the 20% default, keeping bloat minimal under heavy agent execution workloads.
- **`autovacuum_analyze_scale_factor = 0.02`**: Keeps PostgreSQL query planner statistics fresh for optimal index selection on active runs.
- **`autovacuum_vacuum_cost_delay = 10`**: Balances background vacuum I/O with interactive API response latencies.

---

## 4. Partitioning Roadmap (>5M Rows)

When `agent_event_logs` or `run_snapshots` exceed **5,000,000 rows** (~2.5 GB+), migrate to PostgreSQL declarative range partitioning by month.

### Reference Partitioning DDL Pattern:

```sql
-- 1. Create partitioned parent table
CREATE TABLE agent_event_logs_partitioned (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  run_id uuid NOT NULL,
  timestamp timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  event_type varchar(64) NOT NULL,
  summary_text text NOT NULL,
  actor_id uuid,
  cost_delta numeric(10, 6) DEFAULT '0.000000' NOT NULL,
  PRIMARY KEY (id, timestamp)
) PARTITION BY RANGE (timestamp);

-- 2. Create monthly partitions
CREATE TABLE agent_event_logs_y2026m08 PARTITION OF agent_event_logs_partitioned
  FOR VALUES FROM ('2026-08-01 00:00:00+00') TO ('2026-09-01 00:00:00+00');

CREATE TABLE agent_event_logs_y2026m09 PARTITION OF agent_event_logs_partitioned
  FOR VALUES FROM ('2026-09-01 00:00:00+00') TO ('2026-10-01 00:00:00+00');

-- 3. Detach and drop old partitions (Cold storage archival)
-- ALTER TABLE agent_event_logs_partitioned DETACH PARTITION agent_event_logs_y2026m01;
-- pg_dump -t agent_event_logs_y2026m01 > s3://devorbyx-cold-archive/2026-01.sql
-- DROP TABLE agent_event_logs_y2026m01;
```

---

## 5. Retention & Cold Storage Archival Policy

1. **Hot Storage (PostgreSQL):** Retain live `agent_event_logs` and `run_snapshots` for **90 days**.
2. **Warm Storage (Read Replicas / Analytical DB):** 90 days to 1 year.
3. **Cold Storage (Compressed S3 Parquet / SQL Dump):** >1 year for compliance, then automated lifecycle purging.
