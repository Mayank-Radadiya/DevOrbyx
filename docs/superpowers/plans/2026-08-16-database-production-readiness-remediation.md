# Database Schema Remediation Plan (SCHEMA-PRODUCTION-READINESS.md)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remediate all 15 findings from `SCHEMA-PRODUCTION-READINESS.md` across 5 phased stages: relocate the Drizzle schema to `@devorbyx/db` (Phase 0), resolve all 3 blockers (Phase 1), execute tested DDL schema enhancements (Phase 2), implement reversibility/seeding/isolation testing (Phase 3), and document future scalability architectures (Phase 4).

**Architecture:** Standardize the single source of truth for database schema and migrations in `@devorbyx/db` (`packages/db`). Introduce a PgBouncer connection pooler in transaction mode with disabled prepared statement caching, pre-migration vector extension bootstrapping, trigger-based `updated_at` management, robust indexing, safe FK delete rules (`SET NULL` for run triggerers), runtime-validated JSONB payloads, and comprehensive disaster recovery / rollback tooling.

**Tech Stack:** PostgreSQL 16.15, `pgvector`, Drizzle ORM (`drizzle-orm`, `drizzle-kit`, `drizzle-zod`), PgBouncer, Docker Compose, TypeScript / Bun, Python 3.12 (`asyncpg`), Bash.

**Spec:** `SCHEMA-PRODUCTION-READINESS.md`, `TASK-1-33-AUDIT.md`, `task/Task.md` (Tasks 18–33).

## Global Constraints

- Never hand-edit an already-applied migration file. Every schema change goes through `drizzle-kit generate` or `drizzle-kit generate --custom`.
- Always test destructive or structural changes on a disposable scratch database first before applying to the dev database.
- Confirm fresh-DB bootstrap (`db:migrate` from zero on an uninitialized instance) succeeds at every phase.
- Ensure 100% test pass across `@devorbyx/web`, `@devorbyx/db`, and `@devorbyx/api` before completing each phase.

---

## Proposed Changes

```
packages/
  db/
    package.json                                    [MODIFY: dependencies & scripts]
    tsconfig.json                                  [MODIFY: paths & module resolution]
    drizzle.config.ts                               [NEW: Drizzle config for @devorbyx/db]
    src/
      index.ts                                      [MODIFY: export client, schema, relations, zod]
      schema.ts                                     [NEW: relocated schema from apps/web]
      migrate.ts                                    [NEW: relocated migrator with vector extension pre-hook]
      seed.ts                                       [NEW: idempotent demo database seeder]
      migrations/                                   [NEW: relocated migrations 0000-0014 + new DDL]
        rollbacks/                                  [NEW: rollback SQL scripts for all migrations]
    tests/
      db.test.ts                                    [NEW: comprehensive schema & query test suite]
      isolation.test.ts                             [NEW: cross-tenant isolation integration tests]
      rollback.test.ts                              [NEW: forward-rollback-forward verification test]
  shared-types/
    src/
      index.ts                                      [MODIFY: export JSONB schemas & TypeScript types]
apps/
  web/
    package.json                                    [MODIFY: depend on @devorbyx/db]
    drizzle.config.ts                               [MODIFY / REMOVE in favor of packages/db]
    src/
      db/
        index.ts                                    [MODIFY: re-export from @devorbyx/db]
        schema.ts                                   [REMOVE: moved to packages/db]
        migrate.ts                                  [REMOVE: moved to packages/db]
        migrations/                                 [REMOVE: moved to packages/db]
infra/
  docker-compose.yml                                [MODIFY: add pgbouncer container service]
  pgbouncer/
    pgbouncer.ini                                   [NEW: transaction pooling configuration]
    userlist.txt                                    [NEW: authentication credentials file]
  scripts/
    backup-db.sh                                    [NEW: automated pg_dump snapshot & rotation script]
docs/
  DATABASE_DISASTER_RECOVERY.md                     [NEW: snapshot restore, PITR, and DR runbook]
  ROW_LEVEL_SECURITY_BLUEPRINT.md                   [NEW: enterprise RLS policy architecture]
  DATABASE_FUTURE_WORK.md                           [NEW: ENUM evolution, partitioning, HNSW tuning]
SCHEMA-REMEDIATION-REPORT.md                        [NEW: final 15-point verification matrix]
```

---

## Implementation Tasks

### Phase 0 — Relocate Schema to `packages/db` (Fixes Check 15)

#### Task 0.1: Configure `@devorbyx/db` Package Infrastructure

- **Files:**
  - Create: `packages/db/drizzle.config.ts`
  - Modify: `packages/db/package.json`
  - Modify: `packages/db/tsconfig.json`
  - Move: `apps/web/src/db/schema.ts` -> `packages/db/src/schema.ts`
  - Move: `apps/web/src/db/migrate.ts` -> `packages/db/src/migrate.ts`
  - Move: `apps/web/src/db/migrations/` -> `packages/db/src/migrations/`
- **Actions:**
  1. Add dependencies to `packages/db/package.json`: `drizzle-orm`, `drizzle-zod`, `postgres`, `zod`, `@devorbyx/shared-types`.
  2. Add devDependencies: `drizzle-kit`, `@types/node`, `typescript`.
  3. Export client, schema, enums, relations, and zod models in `packages/db/src/index.ts`.
  4. Point `packages/db/drizzle.config.ts` to `./src/schema.ts` and out to `./src/migrations`.

#### Task 0.2: Update Consumers and Monorepo Scripts

- **Files:**
  - Modify: `apps/web/package.json` (add `"@devorbyx/db": "*"`, update scripts)
  - Modify: `apps/web/src/db/index.ts` (re-export `db`, `schema` from `@devorbyx/db`)
  - Modify: `package.json` (root scripts for `db:migrate`, `db:generate`, `db:check`)
  - Modify: `.github/workflows/ci.yml` (point schema checks to `@devorbyx/db`)
- **Actions:**
  1. Update `@devorbyx/web` imports to use `@devorbyx/db`.
  2. Run `bun install` across monorepo.
  3. Run `bun x drizzle-kit check --config packages/db/drizzle.config.ts` to confirm migration sync.
  4. Run monorepo typecheck: `bun run typecheck`.

---

### Phase 1 — Fix the 3 Blockers (Checks 2, 12, 13)

#### Task 1.1: Fix Fresh-DB Bootstrap Failure (Check 2)

- **Files:**
  - Modify: `packages/db/src/migrate.ts`
- **Actions:**
  1. In `runMigrations()`, execute `await sql`CREATE EXTENSION IF NOT EXISTS vector;`` prior to `migrate(db, ...)`.
  2. Test against a temporary empty scratch database (`devorbyx_test_fresh`) and confirm 0000–0014 migrations run with zero errors.

#### Task 1.2: Add PgBouncer Connection Pooler (Check 12)

- **Files:**
  - Create: `infra/pgbouncer/pgbouncer.ini`
  - Create: `infra/pgbouncer/userlist.txt`
  - Modify: `infra/docker-compose.yml`
  - Modify: `packages/db/src/index.ts` (set `{ prepare: false }` for postgres.js client)
  - Modify: `infra/litellm_hooks.py` / `apps/api/app/core/config.py` (set `statement_cache_size=0` on asyncpg pool)
- **Actions:**
  1. Configure PgBouncer in transaction mode (`pool_mode = transaction`, `max_client_conn = 1000`, `default_pool_size = 20`, port 6432).
  2. Add `pgbouncer` service to `infra/docker-compose.yml` depending on `postgres`.
  3. Update connection strings in `.env.example` and documentation.
  4. Smoke test query execution through PgBouncer without prepared statement errors.

#### Task 1.3: Implement Backup, PITR & Disaster Recovery (Check 13)

- **Files:**
  - Create: `infra/scripts/backup-db.sh`
  - Create: `docs/DATABASE_DISASTER_RECOVERY.md`
- **Actions:**
  1. Implement `backup-db.sh` supporting automated `pg_dump` with gzip compression, timestamping, checksum validation, and 30-day retention rotation.
  2. Document standard operating procedures for point-in-time recovery (PITR) via WAL archiving on cloud PostgreSQL (AWS RDS / Neon / Supabase).
  3. Test dump generation and restore against a scratch database.

---

### Phase 2 — Schema Changes & DDL Enhancements (Checks 3, 4, 6, 8)

#### Task 2.1: Implement Shared JSONB Payloads & Runtime Zod Schemas (Check 6)

- **Files:**
  - Modify: `packages/shared-types/src/index.ts`
  - Modify: `packages/db/src/schema.ts`
- **Actions:**
  1. Define and export Zod schemas and TypeScript interfaces in `packages/shared-types`:
     - `PlanPayloadSchema` / `PlanPayload`
     - `PlanEditHistoryItemSchema` / `PlanEditHistoryItem`
     - `RagChunkPayloadSchema` / `RagChunkPayload`
     - `ModelParametersPayloadSchema` / `ModelParametersPayload`
     - `EmbeddingMetadataSchema` / `EmbeddingMetadata`
  2. Annotate `runs.plan`, `runs.planEditHistory`, `runSnapshots.retrievedRagChunks`, `runSnapshots.modelParameters`, and `embeddings.metadata` with `.$type<...>()` in `packages/db/src/schema.ts`.
  3. Add runtime validation helper functions (`validatePlanPayload`, etc.).

#### Task 2.2: Add Missing Indexes, FK Cascade Safety & Triggers (Checks 3, 4, 8)

- **Files:**
  - Modify: `packages/db/src/schema.ts`
  - Create: `packages/db/src/migrations/0015_*.sql` (generated via `drizzle-kit generate`)
  - Create: `packages/db/src/migrations/0016_triggers.sql` (custom SQL migration for `set_updated_at`)
- **Actions:**
  1. **Check 3 (FK Safety):** In `runs`, change `triggeredByUserId` from `.notNull()` with `onDelete: "cascade"` to nullable with `onDelete: "set null"`.
  2. **Check 4 (Indexes):** Add btree indexes in `schema.ts`:
     - `repos.orgId` (`repos_org_id_idx`)
     - `orgMemberships.userId` (`org_memberships_user_id_idx`)
     - `runs.repoId, runs.createdAt` (`runs_repo_id_created_at_idx`)
     - `runs.issueId` (`runs_issue_id_idx`)
     - `runs.status` (`runs_status_idx`)
     - `modelConfigs.repoId` (`model_configs_repo_id_idx`)
     - `byokKeys.orgId` (`byok_keys_org_id_idx`)
     - `notifications.orgId` (`notifications_org_id_idx`)
  3. **Check 8 (Triggers):** Author custom migration `0016_triggers.sql` adding `set_updated_at()` trigger function and `BEFORE UPDATE` triggers to all 10 mutable tables: `orgs`, `users`, `org_memberships`, `repos`, `issues`, `runs`, `blast_radius_rules`, `budget_caps`, `model_configs`, `byok_keys`.
  4. Test DDL migration and trigger execution against scratch database, then apply to dev database.

---

### Phase 3 — Testing & Tooling (Checks 1, 9, 14)

#### Task 3.1: Complete Paired Migration Rollback Scripts & Reversibility Test (Check 1)

- **Files:**
  - Create: `packages/db/src/migrations/rollbacks/0000_*.down.sql` through `0016_*.down.sql`
  - Create: `packages/db/tests/rollback.test.ts`
- **Actions:**
  1. Author paired `.down.sql` scripts for every migration in sequence.
  2. Implement an automated reversibility test that creates a scratch database, migrates forward 0000->latest, rolls back latest->0000, and migrates forward again.

#### Task 3.2: Implement Idempotent Database Seeding Script (Check 14)

- **Files:**
  - Create: `packages/db/src/seed.ts`
  - Modify: `package.json` (add `"db:seed": "bun run --filter=@devorbyx/db db:seed"`)
- **Actions:**
  1. Build `seed.ts` using upserts (`ON CONFLICT DO NOTHING / UPDATE`) to seed:
     - Demo organization (`Acme Engineering`, slug `acme`)
     - Demo user (`DevOrbit Admin`, github_id `devorbyx_admin`) with `owner` role
     - Demo repository (`acme/core-service`) with blast radius rules, no-go zones, model configs, and budget caps
     - Demo issue, completed run, event logs, and snapshot.
  2. Verify running `bun run db:seed` twice produces zero duplicate records.

#### Task 3.3: Multi-Tenancy Isolation Integration Tests & RLS Blueprint (Check 9)

- **Files:**
  - Create: `packages/db/tests/isolation.test.ts`
  - Create: `docs/ROW_LEVEL_SECURITY_BLUEPRINT.md`
- **Actions:**
  1. Add integration tests creating data for Tenant A and Tenant B, verifying queries scoped to Tenant A never return Tenant B records.
  2. Document the enterprise Row Level Security (RLS) blueprint using PostgreSQL session variables (`SET LOCAL app.current_org_id = '...'`).

---

### Phase 4 — Document Can-Defer Items (Checks 5, 10, 11)

#### Task 4.1: Author Database Future Scalability & Operations Guide

- **Files:**
  - Create: `docs/DATABASE_FUTURE_WORK.md`
- **Actions:**
  1. Document **Check 5 (ENUM Extensibility)**: Safe `ALTER TYPE ... ADD VALUE` procedures and criteria for migrating `model_provider` to `varchar` with Zod validation.
  2. Document **Check 10 (High-Growth Tables)**: Monthly range-partitioning design for `agent_event_logs` and 90-day cold-storage archival strategy for `run_snapshots` JSON payloads.
  3. Document **Check 11 (Vector Index Tuning)**: HNSW parameter tuning roadmap (`m = 24`, `ef_construction = 128`, `hnsw.ef_search = 100`) for datasets exceeding 50,000 chunks.

---

### Final Phase — Verification & Reporting

#### Task 5.1: Monorepo Verification & Remediation Report

- **Files:**
  - Create: `SCHEMA-REMEDIATION-REPORT.md`
- **Actions:**
  1. Execute fresh-DB bootstrap test from zero on clean PostgreSQL database.
  2. Run entire monorepo test suite (`bun test` in `@devorbyx/web`, `@devorbyx/db`, and `pytest` in `apps/api`).
  3. Generate `SCHEMA-REMEDIATION-REPORT.md` mapping all 15 audit points from their old status to their new status with verification evidence.

---

## Verification Plan

### Automated Tests

- `bun test` in `packages/db` (schema, rollback reversibility, seeding idempotency, multi-tenant isolation).
- `bun test` in `apps/web` (web client compatibility, UI component queries).
- `pytest` in `apps/api` (scanner, litellm hooks with PgBouncer connection config).
- Monorepo typecheck: `bun run typecheck`.
- Monorepo linting: `bun run lint`.

### Manual / Integration Verification

- Fresh PostgreSQL container bootstrap: `DATABASE_URL=... bun run packages/db/src/migrate.ts`.
- PgBouncer container connection verification and query execution.
- Backup creation and restore validation via `infra/scripts/backup-db.sh`.
- psql verification of triggers on raw `UPDATE` statements.
