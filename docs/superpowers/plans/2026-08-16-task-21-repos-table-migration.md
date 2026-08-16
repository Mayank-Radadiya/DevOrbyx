# Task 21: Repos Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `repos` table in Drizzle ORM and PostgreSQL.

**Architecture:** Add `repoIngestionStatusEnum` and `repos` table definition to `apps/web/src/db/schema.ts` with cascading foreign keys to `orgs`, unique `github_repo_id` string constraint, and default values. Generate migration SQL via Drizzle Kit, apply to local Postgres, and verify with automated schema and live constraint tests.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`), `drizzle-kit`, Bun Test.

**Spec:** Task 21 — Create repos table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- Environment: Next.js (`/apps/web`) with Bun
- UUID Primary Key: `gen_random_uuid()`
- Timestamps: `timestamp with time zone`, `defaultNow().notNull()`
- Foreign Key: `org_id` references `orgs.id` with `onDelete: 'cascade'`
- Enum: `repo_ingestion_status` ('pending', 'indexing', 'ready', 'error')

---

### Task 1: Update Drizzle Schema with Repos Table & Ingestion Status Enum

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `repos`, `repoIngestionStatusEnum`, `Repo`, `NewRepo`, `RepoIngestionStatus`

- [ ] **Step 1: Write the failing tests in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to verify failure**
- [ ] **Step 3: Implement `repoIngestionStatusEnum` and `repos` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema definitions pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0003_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL and foreign keys**

---

### Task 3: Comprehensive Live PostgreSQL Integration & Constraint Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for repo insertion with defaults**
- [ ] **Step 2: Add live DB test for unique `github_repo_id` constraint rejection**
- [ ] **Step 3: Add live DB test for cascading deletion on `orgs.id`**
- [ ] **Step 4: Run `bun test` to verify all tests pass**
- [ ] **Step 5: Run `bun run typecheck` to verify TypeScript type integrity**
