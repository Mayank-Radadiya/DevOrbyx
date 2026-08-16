# Task 27: Blast Radius Rules Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `blast_radius_rules` table in Drizzle ORM and PostgreSQL to store repository-scoped file and line mutation limits for agent guardrails.

**Architecture:** Add `blastRadiusRules` table definition in `apps/web/src/db/schema.ts` with unique constraint on `repo_id`. Generate migration SQL, apply to local Postgres, and verify constraint rejection and cascading/nulling foreign keys.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`), Bun Test.

**Spec:** Task 27 — Create blast_radius_rules table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- UUID Primary Key: `gen_random_uuid()`
- Unique Constraint: `repo_id`
- Foreign Keys: `repo_id` -> `repos.id` (`cascade`), `created_by_user_id` -> `users.id` (`set null`)
- Column Types: `integer()` nullable for `max_files_changed` and `max_lines_changed`, `timestamp` with timezone for `created_at` and `updated_at`.

---

### Task 1: Update Drizzle Schema with Blast Radius Rules Table & Unique Constraint

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `blastRadiusRules`, `BlastRadiusRule`, `NewBlastRadiusRule`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `blastRadiusRules` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema unit tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0009_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, unique constraint, and foreign keys**

---

### Task 3: Comprehensive Live PostgreSQL Integration & Constraint Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for unique constraint violation on duplicate `repo_id` insert**
- [ ] **Step 2: Add live DB test for unbounded limit nullability semantics**
- [ ] **Step 3: Add live DB test for `onDelete: "set null"` when creator user is deleted**
- [ ] **Step 4: Add live DB test for `onDelete: "cascade"` when parent repo is deleted**
- [ ] **Step 5: Run `bun test` and `bun run typecheck`**
