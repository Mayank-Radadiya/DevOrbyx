# Task 25: Run Snapshots Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `run_snapshots` table in Drizzle ORM and PostgreSQL to store deterministic replay contexts (prompts, RAG chunks, model parameters, raw model response) for agent execution steps.

**Architecture:** Add `runSnapshots` table definition in `apps/web/src/db/schema.ts` with compound index on `(run_id, step_number)`. Generate migration SQL, apply to local Postgres, and verify cascading deletion on `event_id` and `run_id`.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`), Bun Test.

**Spec:** Task 25 — Create run_snapshots table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- UUID Primary Key: `gen_random_uuid()`
- Compound Index: `(run_id, step_number)`
- Foreign Keys: `event_id` -> `agent_event_logs.id` (`cascade`), `run_id` -> `runs.id` (`cascade`)
- Column Types: standard `text()` for `full_system_prompt`, `full_user_prompt`, `raw_llm_response`; `jsonb()` for `retrieved_rag_chunks` and `model_parameters`; `varchar(40)` for `repo_commit_sha`; `varchar(64)` for `model_name`.

---

### Task 1: Update Drizzle Schema with Run Snapshots Table & Compound Index

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `runSnapshots`, `RunSnapshot`, `NewRunSnapshot`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `runSnapshots` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema unit tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0007_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, foreign keys, types, and index**

---

### Task 3: Comprehensive Live PostgreSQL Integration & Cascade Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for snapshot insertion with large prompts and JSONB payloads**
- [ ] **Step 2: Add live DB test for compound index query ordered by `(run_id, step_number)`**
- [ ] **Step 3: Add live DB test for cascade delete on `agent_event_logs`**
- [ ] **Step 4: Add live DB test for cascade delete on `runs`**
- [ ] **Step 5: Run `bun test` and `bun run typecheck`**
