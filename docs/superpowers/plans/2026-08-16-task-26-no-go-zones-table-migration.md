# Task 26: No-Go Zones Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `no_go_zones` table in Drizzle ORM and PostgreSQL to store repository path exclusion rules preventing autonomous agent tampering with forbidden files.

**Architecture:** Add `noGoZones` table definition in `apps/web/src/db/schema.ts` with compound unique constraint on `(repo_id, file_pattern)`. Generate migration SQL, apply to local Postgres, and verify constraint rejection and cascading/nulling foreign keys.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`), Bun Test.

**Spec:** Task 26 — Create no_go_zones table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- UUID Primary Key: `gen_random_uuid()`
- Compound Unique Constraint: `(repo_id, file_pattern)`
- Foreign Keys: `repo_id` -> `repos.id` (`cascade`), `created_by_user_id` -> `users.id` (`set null`)
- Column Types: `text()` for `file_pattern` and `reason`, `timestamp` with timezone for `created_at`.

---

### Task 1: Update Drizzle Schema with No-Go Zones Table & Unique Constraint

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `noGoZones`, `NoGoZone`, `NewNoGoZone`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `noGoZones` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema unit tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0008_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, unique constraints, and foreign keys**

---

### Task 3: Comprehensive Live PostgreSQL Integration & Constraint Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for compound unique constraint violation on duplicate `(repo_id, file_pattern)`**
- [ ] **Step 2: Add live DB test for case sensitivity in file pattern preservation**
- [ ] **Step 3: Add live DB test for `onDelete: "set null"` when creator user is deleted**
- [ ] **Step 4: Add live DB test for `onDelete: "cascade"` when parent repo is deleted**
- [ ] **Step 5: Run `bun test` and `bun run typecheck`**
