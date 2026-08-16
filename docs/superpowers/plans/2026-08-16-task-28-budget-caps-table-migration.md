# Task 28: Budget Caps Table Migration & LiteLLM Pre-Hook Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `budget_caps` table in Drizzle ORM and PostgreSQL, and un-stub the LiteLLM proxy pre-hook to actively query and enforce hard compute budget caps.

**Architecture:** Add `budgetCapTypeEnum` and `budgetCaps` table definition in `apps/web/src/db/schema.ts` with compound unique constraints. Generate migration SQL, apply to local Postgres. Wire `check_budget_cap` in `infra/litellm_hooks.py` to query PostgreSQL and block requests when `current_spend >= cap_amount`.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`, `asyncpg`), Python, LiteLLM, Pytest, Bun Test.

**Spec:** Task 28 — Create budget_caps table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- Hook location: `/infra/litellm_hooks.py`
- UUID Primary Key: `gen_random_uuid()`
- Enum: `budget_cap_type` (`'per_issue'`, `'per_repo_monthly'`, `'per_org_monthly'`)
- Precision: `cap_amount` numeric(10, 2), `current_spend` numeric(10, 6) default '0.000000'
- Unique Constraints: `(org_id, repo_id, cap_type)` and partial index for `repo_id IS NULL`
- Foreign Keys: `org_id` -> `orgs.id` (`cascade`), `repo_id` -> `repos.id` (`cascade`), `created_by_user_id` -> `users.id` (`set null`)
- Hard budget enforcement: fail closed when `current_spend >= cap_amount`.

---

### Task 1: Update Drizzle Schema with Budget Caps Table & Enum

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `budgetCapTypeEnum`, `budgetCaps`, `BudgetCapType`, `BudgetCap`, `NewBudgetCap`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `budgetCapTypeEnum` and `budgetCaps` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema unit tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0010_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, enum, unique constraints, and foreign keys**

---

### Task 3: Un-Stub LiteLLM Pre-Hook for Active Database Budget Enforcement

**Files:**

- Modify: `infra/litellm_hooks.py`
- Modify: `apps/api/tests/test_litellm_hooks.py`

- [ ] **Step 1: Update `check_budget_cap` in `infra/litellm_hooks.py` with asyncpg query logic**
- [ ] **Step 2: Update `async_pre_call_hook` to await budget check and raise `BudgetLimitExceededException`**
- [ ] **Step 3: Add unit & live DB tests in `apps/api/tests/test_litellm_hooks.py`**
- [ ] **Step 4: Run `uv run pytest` in `apps/api`**

---

### Task 4: Comprehensive Live PostgreSQL Integration & Cascade Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for org-wide and repo-scoped budget caps**
- [ ] **Step 2: Add live DB test for unique constraints on `(org_id, repo_id, cap_type)` and NULL `repo_id`**
- [ ] **Step 3: Add live DB test for `onDelete: "set null"` when creator user is deleted**
- [ ] **Step 4: Add live DB test for `onDelete: "cascade"` when parent org/repo is deleted**
- [ ] **Step 5: Run `bun test` and `bun run typecheck`**
