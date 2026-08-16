# DevOrbit Database Schema: Production Readiness & Extensibility Audit (Part B)

> **Audit Date:** August 16, 2026  
> **Target Scope:** Production Readiness, Scalability, Extensibility, and Architectural Resilience (Tasks 18–33)  
> **Database Engine:** PostgreSQL 16.15 with `pgvector` extension  
> **ORM & Migration Tooling:** Drizzle ORM (`drizzle-orm` v0.45.2, `drizzle-kit` v0.31.10)

---

## 1. Executive Summary

This audit evaluates the DevOrbit database schema against **15 core production-readiness criteria**: migration reversibility, fresh-DB reproducibility, foreign key safety, indexing performance, enum extensibility, JSONB typing, timestamp handling, trigger automation, multi-tenancy isolation, table growth management, vector index tuning, connection pooling, disaster recovery, test fixture seeding, and monorepo schema-as-code hygiene.

### Risk Summary Dashboard

| Status Category                 | Count | Primary Impact Areas                                                                                                                                                                |
| :------------------------------ | :---: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🛑 **BLOCKER**                  | **3** | Fresh-DB pgvector bootstrap failure, missing connection pooler (PgBouncer), zero backup/PITR strategy                                                                               |
| ⚠️ **SHOULD-FIX-BEFORE-LAUNCH** | **7** | Cascade deletion of run history, missing FK indexes, client-only `updated_at`, bare JSONB typing, missing DB seed script, isolated schema in `apps/web`, missing rollback playbooks |
| ℹ️ **CAN-DEFER**                | **4** | Enum type evolution, large-table partitioning, pgvector HNSW hyperparameter tuning, database-level RLS                                                                              |
| ✅ **SAFE / PASS**              | **1** | Strict 100% `TIMESTAMPTZ` timezone consistency across all 25 timestamp columns                                                                                                      |

---

## 2. Detailed Findings by Area

---

### Check 1: Migration Reversibility

- **Current State:** Drizzle migrations (`apps/web/src/db/migrations/0000` through `0014`) are forward-only SQL files (`--> statement-breakpoint`). Drizzle Kit does not generate or execute `.down.sql` rollback files automatically. Reversing migrations requires manual DDL authoring (`DROP TABLE`, `DROP TYPE`, `ALTER TABLE DROP COLUMN`).
- **Test Evidence:** Manual rollback statements for migrations `0014` (`notifications`), `0013` (`embeddings`), and `0012` (`byok_keys`) were executed against a scratch database and confirmed clean schema restoration.
- **Risk Level:** ⚠️ **SHOULD-FIX-BEFORE-LAUNCH**
- **Recommended Change:**
  1. Author and maintain paired rollback scripts under `apps/web/src/db/migrations/rollbacks/`.
  2. Implement an automated CI test step that applies all migrations forward, executes rollbacks, and re-applies migrations to guarantee reversibility without schema residue.

---

### Check 2: Fresh-DB Reproducibility

- **Current State:** **Reproducibility Failure Detected on Empty Postgres Instances.**
  When running `bun run apps/web/src/db/migrate.ts` against a fresh, uninitialized PostgreSQL database (`devorbyx_test_scratch`), the migration halted on migration `0013_overconfident_lucky_pierre.sql` with:
  ```
  PostgresError: type "vector" does not exist (code: 42704)
  ```
  `CREATE EXTENSION IF NOT EXISTS vector;` is located in `infra/init.sql`, which Docker executes _only once_ during initial volume creation. Any standalone database (AWS RDS, Neon, Supabase, CI test containers) bootstrapping from zero through `db:migrate` will crash.
- **Risk Level:** 🛑 **BLOCKER**
- **Recommended Change:** Add `CREATE EXTENSION IF NOT EXISTS vector;` directly into `apps/web/src/db/migrate.ts` as a pre-migration bootstrap step before applying Drizzle migrations:
  ```typescript
  // apps/web/src/db/migrate.ts
  await sql`CREATE EXTENSION IF NOT EXISTS vector;`;
  await migrate(db, { migrationsFolder });
  ```

---

### Check 3: Foreign Key `ON DELETE` Behavior

- **Current State:**
  - `runs.triggered_by_user_id` has `ON DELETE CASCADE` (`runs_triggered_by_user_id_users_id_fk`). If a user record is removed from `users`, **all runs they ever triggered, along with all associated `agent_event_logs`, `run_snapshots`, and `notifications`, will be irreversibly deleted.** This destroys billing audit trails, compliance history, and execution metrics.
  - Other delete rules are properly structured: `orgs` cascading to `repos`, `org_memberships`, `budget_caps`, and `byok_keys`; `runs.approved_by_user_id` and audit actors using `ON DELETE SET NULL`.
- **Risk Level:** ⚠️ **SHOULD-FIX-BEFORE-LAUNCH**
- **Recommended Change:**
  1. Make `runs.triggered_by_user_id` nullable and change its foreign key rule to `ON DELETE SET NULL`, OR
  2. Adopt a strict soft-delete pattern on `users` (`deleted_at TIMESTAMPTZ NULL`) and set the FK constraint to `ON DELETE RESTRICT` to prevent accidental loss of historical run data.

---

### Check 4: Index Coverage Beyond Primary Keys

- **Current State:** Comprehensive audit of `pg_indexes` revealed multiple high-traffic foreign key and filter columns lacking btree indexes:
  1. `repos.org_id`: Missing. Full table scan on every org dashboard loading its repositories.
  2. `org_memberships.user_id`: Missing. The unique constraint is `(org_id, user_id)` (with `org_id` leading). Querying `SELECT * FROM org_memberships WHERE user_id = ?` cannot efficiently use this composite index.
  3. `runs.repo_id`, `runs.issue_id`, `runs.status`, `runs.triggered_by_user_id`: Missing. Filtering runs by repo, issue, or queue status (`WHERE status IN ('queued', 'executing')`) requires sequential scans across the entire `runs` table.
  4. `model_configs.repo_id`: Missing. Repo model resolution requires sequential scans.
  5. `byok_keys.org_id`: Missing.
  6. `notifications.org_id`: Missing.
- **Risk Level:** ⚠️ **SHOULD-FIX-BEFORE-LAUNCH**
- **Recommended Change:** Add the following indexes to `apps/web/src/db/schema.ts` and generate a migration:
  ```typescript
  // In repos:
  index("repos_org_id_idx").on(t.orgId);

  // In orgMemberships:
  index("org_memberships_user_id_idx").on(t.userId);

  // In runs:
  (index("runs_repo_id_created_at_idx").on(t.repoId, t.createdAt),
    index("runs_issue_id_idx").on(t.issueId),
    index("runs_status_idx").on(t.status));

  // In modelConfigs & byokKeys:
  index("model_configs_repo_id_idx").on(t.repoId);
  index("byok_keys_org_id_idx").on(t.orgId);
  ```

---

### Check 5: ENUM Extensibility Risk

- **Current State:** PostgreSQL ENUM types are used for `run_status` (21 values), `org_role` (4), `repo_ingestion_status` (4), `issue_state` (2), `budget_cap_type` (3), `model_provider` (4), `chunk_type` (5), and `notification_type` (6). PostgreSQL 16 supports `ALTER TYPE ... ADD VALUE` inside transactions. However, PostgreSQL provides no `ALTER TYPE ... DROP VALUE` command; removing or renaming an enum value requires creating a replacement type and migrating column data.
- **Risk Level:** ℹ️ **CAN-DEFER**
- **Recommended Change:**
  - For `run_status` and `org_role`, ENUMs are appropriate given the bounded state machine. Document the migration pattern for adding future states:
    ```sql
    ALTER TYPE "run_status" ADD VALUE IF NOT EXISTS 'new_state_name';
    ```
  - For rapidly evolving open sets (e.g. `model_provider` with new LLMs like DeepSeek, Mistral, Groq, Bedrock), plan a Phase 2 migration to `varchar(64)` with Zod-level application validation.

---

### Check 6: JSONB Schema Documentation & Type Safety

- **Current State:**
  - `issues.ai_triage` uses `.$type<IssueTriageSummary>()` from `@devorbyx/shared-types`.
  - `issues.labels` uses `.$type<string[]>()`.
  - `runs.plan`, `runs.plan_edit_history`, `run_snapshots.retrieved_rag_chunks`, `run_snapshots.model_parameters`, and `embeddings.metadata` are defined as raw, un-parameterized `jsonb()`. No TypeScript contracts or Zod runtime validation schemas exist for their payload structures.
- **Risk Level:** ⚠️ **SHOULD-FIX-BEFORE-LAUNCH**
- **Recommended Change:** Define strong TypeScript interfaces and Zod schemas in `packages/shared-types` (e.g., `PlanPayload`, `PlanEditHistory`, `RagChunkPayload`, `ModelParametersPayload`, `EmbeddingMetadata`) and bind them in `schema.ts`:
  ```typescript
  plan: jsonb("plan").$type<PlanPayload>(),
  planEditHistory: jsonb("plan_edit_history").$type<PlanEditHistoryItem[]>(),
  retrievedRagChunks: jsonb("retrieved_rag_chunks").$type<RagChunkPayload[]>().notNull(),
  modelParameters: jsonb("model_parameters").$type<ModelParametersPayload>().notNull(),
  metadata: jsonb("metadata").$type<EmbeddingMetadata>(),
  ```

---

### Check 7: Timestamp Consistency

- **Current State:** All 25 timestamp columns across all 15 tables (`created_at`, `updated_at`, `timestamp`, `period_start`) are defined as `timestamp with time zone` (`TIMESTAMPTZ`) with `mode: "date"`. Zero bare `TIMESTAMP WITHOUT TIME ZONE` columns exist in the database catalog.
- **Risk Level:** ✅ **SAFE / PASS**
- **Recommended Change:** Maintain this strict `TIMESTAMPTZ` standard across all future migrations.

---

### Check 8: `updated_at` Auto-Maintenance

- **Current State:** `updated_at` columns utilize Drizzle's client-side `$onUpdate(() => new Date())` hook. PostgreSQL database triggers do not exist (`information_schema.triggers` returns 0 rows). Updates executed via raw SQL (such as FastAPI services, LiteLLM proxy hooks, or direct psql scripts) will fail to refresh `updated_at` unless explicitly passed in the `UPDATE ... SET` clause.
- **Risk Level:** ⚠️ **SHOULD-FIX-BEFORE-LAUNCH**
- **Recommended Change:** Add a database-level trigger function and attach it to all mutable tables via a new migration:
  ```sql
  CREATE OR REPLACE FUNCTION set_updated_at()
  RETURNS TRIGGER AS $$
  BEGIN
    NEW.updated_at = clock_timestamp();
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql;

  CREATE TRIGGER set_orgs_updated_at BEFORE UPDATE ON orgs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  CREATE TRIGGER set_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  CREATE TRIGGER set_repos_updated_at BEFORE UPDATE ON repos FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  CREATE TRIGGER set_issues_updated_at BEFORE UPDATE ON issues FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  CREATE TRIGGER set_runs_updated_at BEFORE UPDATE ON runs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  ```

---

### Check 9: Multi-Tenancy Scoping

- **Current State:**
  - Multi-tenant data isolation is structured hierarchically: top-level tables (`org_memberships`, `repos`, `budget_caps`, `byok_keys`, `notifications`) reference `org_id` directly; child entities (`issues`, `runs`, `agent_event_logs`, `run_snapshots`, `no_go_zones`, `blast_radius_rules`, `model_configs`, `embeddings`) resolve tenancy via `repo_id -> repos.org_id`.
  - No database-level Row Level Security (RLS) is currently enabled (`relrowsecurity = false` across all tables). Multi-tenancy enforcement relies strictly on application-layer query predicates.
- **Risk Level:** ⚠️ **SHOULD-FIX-BEFORE-LAUNCH**
- **Recommended Change:**
  1. Add automated integration tests verifying that queries for repos, issues, and runs never return cross-tenant data when user session context is scoped.
  2. Implement an RLS policy blueprint using PostgreSQL session configuration (`SET LOCAL app.current_org_id = '...'`) before multi-tenant enterprise deployment.

---

### Check 10: High-Growth Table Strategy

- **Current State:** `agent_event_logs`, `run_snapshots`, and `embeddings` are standard unpartitioned heap tables. Because autonomous agent runs produce dozens of event log entries and large context snapshots per step, these tables will accumulate millions of records under continuous usage.
- **Risk Level:** ℹ️ **CAN-DEFER**
- **Recommended Change:**
  - Document a data lifecycle policy:
    1. Partition `agent_event_logs` by month using PostgreSQL range partitioning (`PARTITION BY RANGE (timestamp)`).
    2. Implement an archival job to offload snapshot JSON payloads older than 90 days from `run_snapshots` to S3/GCS cold storage while retaining lightweight metadata in Postgres.

---

### Check 11: Vector Index Tuning

- **Current State:** `embeddings_embedding_hnsw_idx` uses pgvector default index parameters (`m = 16`, `ef_construction = 64`, `reloptions` is unset).
- **Risk Level:** ℹ️ **CAN-DEFER**
- **Recommended Change:** For small-to-medium codebases, defaults provide acceptable retrieval performance. Prior to indexing repositories exceeding 50,000 code/doc chunks, tune index creation parameters in a future migration:
  ```sql
  CREATE INDEX embeddings_embedding_hnsw_idx
  ON embeddings USING hnsw (embedding vector_cosine_ops)
  WITH (m = 24, ef_construction = 128);
  ```
  Set `hnsw.ef_search = 100` in application query sessions to optimize retrieval recall.

---

### Check 12: Connection Pooling

- **Current State:** Direct client connections are opened from `@devorbyx/web` (`postgres.js`), `apps/api` (`asyncpg`), `infra/litellm_hooks.py` (`asyncpg` pool max 5), and Temporal workers. No PgBouncer or connection pooler is configured in `infra/docker-compose.yml` or production manifests. In serverless and multi-worker environments, concurrent traffic will rapidly exceed PostgreSQL's `max_connections` limit.
- **Risk Level:** 🛑 **BLOCKER**
- **Recommended Change:**
  1. Add a PgBouncer container to `infra/docker-compose.yml` operating in transaction-pooling mode (`pool_mode = transaction`).
  2. Mandate AWS RDS Proxy or Supavisor in production cloud architecture blueprints.

---

### Check 13: Backup & Point-in-Time Recovery (PITR)

- **Current State:** **Zero backup scripts, scheduled `pg_dump` jobs, WAL archiving, or PITR recovery playbooks exist in the repository.**
- **Risk Level:** 🛑 **BLOCKER**
- **Recommended Change:**
  1. Implement automated daily backup script `infra/scripts/backup-db.sh` using `pg_dump` with S3 artifact upload and 30-day retention rotation.
  2. Configure PostgreSQL continuous archiving (WAL archiving via `pgBackRest` or AWS RDS automated snapshots with 35-day PITR).
  3. Document a disaster recovery runbook under `docs/DATABASE_DISASTER_RECOVERY.md`.

---

### Check 14: Seed & Fixture Data

- **Current State:** HashiCorp Vault secrets have automated seeding (`infra/scripts/init-vault.sh`, `bun run vault:seed`), but there is no database seeding script (`db:seed`) for PostgreSQL. New developers and automated CI pipelines start with empty tables, requiring manual mock inserts to test dashboard workflows.
- **Risk Level:** ⚠️ **SHOULD-FIX-BEFORE-LAUNCH**
- **Recommended Change:** Create `apps/web/src/db/seed.ts` and add `bun run db:seed` to `package.json` to idempotently populate:
  - Demo Organization (`acme-corp`)
  - Demo User (`devorbyx-dev`) and Owner Membership
  - Demo Repositories with baseline `blast_radius_rules`, `no_go_zones`, `budget_caps`, and `model_configs`
  - Sample Issues and completed Runs with event logs.

---

### Check 15: Schema-as-Code Hygiene & Monorepo Organization

- **Current State:** The canonical Drizzle schema (`schema.ts`), migrations (`migrations/`), and migrator (`migrate.ts`) reside inside `apps/web/src/db`. `packages/db` is an unpopulated stub (`ORM_DIALECT = "drizzle-pg"`). When backend workers (FastAPI, TypeScript Temporal workers, SSE relay) need access to schema types, having them bound inside the Next.js app leads to unnatural cross-package import boundaries.
- **Risk Level:** ⚠️ **SHOULD-FIX-BEFORE-LAUNCH**
- **Recommended Change:** Move `schema.ts`, `migrate.ts`, and migrations into `@devorbyx/db` (`packages/db`), and have `@devorbyx/web`, `@devorbyx/sse-relay`, and Temporal workers import schema entities directly from `@devorbyx/db`.

---

## 3. Prioritized Action List (Top 5 Launch Fixes)

If deploying this database to staging or production next week, execute these 5 fixes first:

1. **Fix Fresh-DB Bootstrap Extension Failure (Check 2 — BLOCKER)**  
   _Action:_ Update `apps/web/src/db/migrate.ts` to execute `CREATE EXTENSION IF NOT EXISTS vector;` before applying Drizzle migrations so cloud and CI databases bootstrap cleanly.

2. **Configure PgBouncer / Connection Pooling (Check 12 — BLOCKER)**  
   _Action:_ Add PgBouncer to `infra/docker-compose.yml` and wire connection pooling URLs to prevent Next.js and worker connection exhaustion.

3. **Implement Database Backup & Disaster Recovery Automation (Check 13 — BLOCKER)**  
   _Action:_ Add automated `pg_dump` snapshot script (`infra/scripts/backup-db.sh`) and configure production WAL archiving.

4. **Add Missing Foreign Key & Status Indexes (Check 4 — SHOULD-FIX)**  
   _Action:_ Add btree indexes on `repos.org_id`, `org_memberships.user_id`, `runs.repo_id`, `runs.issue_id`, `runs.status`, `model_configs.repo_id`, and `byok_keys.org_id`.

5. **Protect Run History on User Deletion (Check 3 — SHOULD-FIX)**  
   _Action:_ Change `runs.triggered_by_user_id` to nullable with `ON DELETE SET NULL` or enforce soft-deletion on `users` to safeguard billing and audit logs.
