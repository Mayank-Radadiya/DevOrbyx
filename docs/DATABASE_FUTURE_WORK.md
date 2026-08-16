# Database Future Scalability & Architecture Roadmap

This document outlines DevOrbit's technical roadmap for database scalability, partition management, ENUM schema evolution, and vector search optimization as data volume scales into production.

---

## 1. ENUM Extensibility & Schema Evolution (Check 5)

### 1.1 Current Architecture

DevOrbit utilizes PostgreSQL native `pgEnum` types for strict database-level domain constraint enforcement across 7 enums:

- `org_role`: `owner`, `maintainer`, `contributor`, `viewer`
- `repo_ingestion_status`: `pending`, `indexing`, `ready`, `error`
- `issue_state`: `open`, `closed`
- `run_status`: 21 discrete lifecycle states
- `budget_cap_type`: `per_issue`, `per_repo_monthly`, `per_org_monthly`
- `model_provider`: `anthropic`, `openai`, `google`, `custom`
- `chunk_type`: `code`, `issue`, `pr`, `commit`, `doc`
- `notification_type`: 6 platform alert types

### 1.2 Adding New Values Safely

PostgreSQL allows adding new values to an existing ENUM type without locking the table:

```sql
-- Safe, non-blocking enum value additions in PostgreSQL 12+
ALTER TYPE "public"."model_provider" ADD VALUE IF NOT EXISTS 'deepseek';
ALTER TYPE "public"."model_provider" ADD VALUE IF NOT EXISTS 'mistral';
ALTER TYPE "public"."model_provider" ADD VALUE IF NOT EXISTS 'cohere';
```

> [!NOTE]
> PostgreSQL transactions containing `ALTER TYPE ... ADD VALUE` cannot immediately execute subsequent statements using the new enum value within the exact same transaction block. Drizzle migrations that add an enum value and insert seed data with that value should be split into two separate migration steps.

### 1.3 Transition Plan for High-Velocity Enums

For fields like `model_provider` where new AI foundation providers emerge rapidly, future migrations can convert the column to `varchar(64)` validated strictly at the application boundary via Zod:

```sql
-- Zero-downtime transition from pgEnum to varchar(64)
ALTER TABLE model_configs ALTER COLUMN provider TYPE varchar(64);
ALTER TABLE byok_keys ALTER COLUMN provider TYPE varchar(64);
DROP TYPE "public"."model_provider";
```

---

## 2. High-Growth Tables: Partitioning & Cold Storage (Check 10)

### 2.1 `agent_event_logs` Table Partitioning

The `agent_event_logs` table records real-time execution steps, tool invocations, and token metrics. At 1,000 daily runs with ~50 events per run, the table accumulates ~1.5 million rows per month.

#### Monthly Range-Partitioning Design:

```sql
-- Convert agent_event_logs to declarative range-partitioned table
CREATE TABLE agent_event_logs_partitioned (
  id uuid DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  timestamp timestamptz DEFAULT clock_timestamp() NOT NULL,
  event_type varchar(64) NOT NULL,
  summary_text text NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  cost_delta numeric(10, 6) DEFAULT '0.000000' NOT NULL,
  PRIMARY KEY (id, timestamp)
) PARTITION BY RANGE (timestamp);

-- Automated monthly partition creation
CREATE TABLE agent_event_logs_y2026m08 PARTITION OF agent_event_logs_partitioned
  FOR VALUES FROM ('2026-08-01 00:00:00+00') TO ('2026-09-01 00:00:00+00');

CREATE TABLE agent_event_logs_y2026m09 PARTITION OF agent_event_logs_partitioned
  FOR VALUES FROM ('2026-09-01 00:00:00+00') TO ('2026-10-01 00:00:00+00');
```

_Benefits:_ Fast partition pruning on time-range queries, instant historical data drops (`DROP TABLE agent_event_logs_y2025m01`) without row-by-row `DELETE` vacuum overhead.

### 2.2 `run_snapshots` 90-Day Cold Storage Archival

The `run_snapshots` table stores heavy execution context (system prompts, retrieved code chunks, raw model responses). A single complex run snapshot can consume 50KB–200KB of JSONB storage.

#### Archival Strategy:

1. **Active Window (0–90 Days):** Stored directly in PostgreSQL `run_snapshots` for instant web replay and debugging.
2. **Archival Job (90+ Days):** A scheduled Temporal workflow or cron job extracts completed run snapshots, serializes them to compressed Parquet / JSON Lines, and uploads them to S3/GCS (`s3://devorbyx-cold-storage/snapshots/{org_id}/{run_id}.json.gz`).
3. **Database Pointer:** The `raw_llm_response` and `retrieved_rag_chunks` fields are pruned from PostgreSQL and replaced with an external `storage_url` pointer.

---

## 3. Vector Index Tuning at Scale (Check 11)

### 3.1 pgvector HNSW Tuning Parameters

DevOrbit uses Hierarchical Navigable Small World (HNSW) indexing on 1536-dimensional OpenAI embeddings (`vector_cosine_ops`).

#### Current Baseline (Default for < 50k Chunks):

- `m = 16`: Number of bidirectional links per node.
- `ef_construction = 64`: Size of the dynamic candidate list during index construction.

#### Scale Roadmap (> 50k Code & Doc Chunks):

For enterprise repositories with hundreds of thousands of vector embeddings, rebuild the index with optimized build parameters:

```sql
-- Drop baseline index
DROP INDEX IF EXISTS "embeddings_embedding_hnsw_idx";

-- Set temporary memory for fast build
SET maintenance_work_mem = '2GB';
SET max_parallel_maintenance_workers = 4;

-- Create high-recall HNSW index
CREATE INDEX "embeddings_embedding_hnsw_idx" ON "embeddings"
  USING hnsw ("embedding" vector_cosine_ops)
  WITH (m = 24, ef_construction = 128);

RESET maintenance_work_mem;
```

#### Query-Time Recall Optimization:

At query time, configure `hnsw.ef_search` dynamically on search queries to balance query latency vs recall precision:

```sql
-- For high-precision code similarity search (Recall > 99%)
SET LOCAL hnsw.ef_search = 100;
SELECT id, chunk_text, (1 - (embedding <=> $1)) AS similarity
FROM embeddings
WHERE repo_id = $2
ORDER BY embedding <=> $1
LIMIT 10;
```
