# Task 24: Agent Event Logs Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `agent_event_logs` table in Drizzle ORM and PostgreSQL, and un-stub the LiteLLM post-call success hook to record immutable audit log entries.

**Architecture:** Add `agentEventLogs` table definition in `apps/web/src/db/schema.ts` with `clock_timestamp()` default and compound index on `(run_id, timestamp)`. Generate migration SQL, apply to local Postgres, and un-stub `infra/litellm_hooks.py` with `asyncpg` connection pooling to record `LLM_CALL` events.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`, `asyncpg`), LiteLLM, Bun Test, Pytest.

**Spec:** Task 24 — Create agent_event_logs table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- Hook location: `/infra/litellm_hooks.py`
- UUID Primary Key: `gen_random_uuid()`
- Timestamp: `default(sql\`clock_timestamp()\`)`, `notNull()`(do not use`now()`)
- Compound Index: `(run_id, timestamp)`
- Foreign Keys: `run_id` -> `runs.id` (`cascade`), `actor_id` -> `users.id` (`set null`)
- Immutable append-only audit trail

---

### Task 1: Update Drizzle Schema with Agent Event Logs Table & Compound Index

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `agentEventLogs`, `AgentEventLog`, `NewAgentEventLog`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `agentEventLogs` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0006_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, `clock_timestamp()`, foreign keys, and index**

---

### Task 3: Un-Stub LiteLLM Post-Call Hook for Database Audit Persistence

**Files:**

- Modify: `infra/litellm_hooks.py`
- Modify: `infra/docker-compose.yml`
- Modify: `apps/api/tests/test_litellm_hooks.py`

- [ ] **Step 1: Add asyncpg DB event logger in `infra/litellm_hooks.py`**
- [ ] **Step 2: Update `async_success_hook` to persist LLM_CALL audit records**
- [ ] **Step 3: Add `DATABASE_URL` to `infra/docker-compose.yml` for litellm service**
- [ ] **Step 4: Write tests in `apps/api/tests/test_litellm_hooks.py` and verify with `uv run pytest`**

---

### Task 4: Comprehensive Live PostgreSQL Integration & Chronology Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for chronological microsecond timestamp ordering (`clock_timestamp()`)**
- [ ] **Step 2: Add live DB test for compound index query by `(run_id, timestamp)`**
- [ ] **Step 3: Add live DB test for cascade delete on parent `run`**
- [ ] **Step 4: Run `bun test`, `uv run pytest`, and `bun run typecheck`**
