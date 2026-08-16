# Task 23: Runs Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `runs` table in Drizzle ORM and PostgreSQL.

**Architecture:** Add `runStatusEnum` (21 states) and `runs` table definition to `apps/web/src/db/schema.ts` with cascading foreign keys to `repos.id`, `issues.id`, `users.id`, nullable `approved_by_user_id` with `onDelete: 'set null'`, and `numeric({ precision: 10, scale: 6 })` `total_cost`. Generate migration SQL via Drizzle Kit, apply to local Postgres, and verify with comprehensive schema and live integration tests.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`), `@devorbyx/shared-types`, `drizzle-kit`, Bun Test.

**Spec:** Task 23 — Create runs table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- Environment: Next.js (`/apps/web`) with Bun
- UUID Primary Key: `gen_random_uuid()`
- Timestamps: `timestamp with time zone`, `defaultNow().notNull()`
- Foreign Keys: `repo_id` (`cascade`), `issue_id` (`cascade`), `triggered_by_user_id` (`cascade`), `approved_by_user_id` (`set null`)
- Enum: `run_status` (21 states)
- Numeric precision: `numeric(10, 6)` defaulting to `'0.000000'`

---

### Task 1: Update Drizzle Schema with Runs Table & Run Status Enum

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `runs`, `runStatusEnum`, `Run`, `NewRun`, `RunStatusEnum`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `runStatusEnum` and `runs` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0005_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, enum, foreign keys, numeric precision, and defaults**

---

### Task 3: Comprehensive Live PostgreSQL Integration & Constraint Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for minimal run insertion with defaults (`status = 'queued'`, `totalCost = '0.000000'`)**
- [ ] **Step 2: Add live DB test for state transitions, approval workflow, and JSONB plan updates**
- [ ] **Step 3: Add live DB test for cascading deletions on parent `issue` and `repo`**
- [ ] **Step 4: Add live DB test for `approvedByUserId` set to null on user deletion**
- [ ] **Step 5: Run `bun test` and `bun run typecheck`**
