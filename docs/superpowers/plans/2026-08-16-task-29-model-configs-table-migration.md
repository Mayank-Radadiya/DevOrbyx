# Task 29: Model Configs Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `model_configs` table in Drizzle ORM and PostgreSQL to store repository-specific LLM provider and model selections overriding platform defaults.

**Architecture:** Add `modelProviderEnum` and `modelConfigs` table definition in `apps/web/src/db/schema.ts` with cascading foreign key to `repos`. Generate migration SQL, apply to local Postgres, and verify defaults and cascading deletion.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`), Bun Test.

**Spec:** Task 29 — Create model_configs table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- UUID Primary Key: `gen_random_uuid()`
- Enum: `model_provider` (`'anthropic'`, `'openai'`, `'google'`, `'custom'`)
- Column Types: `varchar(128)` for `model_name`, `boolean` for `is_default` default `true`, `timestamp` with timezone for `created_at` and `updated_at`.
- Foreign Keys: `repo_id` -> `repos.id` (`cascade`).

---

### Task 1: Update Drizzle Schema with Model Configs Table & Enum

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `modelProviderEnum`, `modelConfigs`, `ModelProvider`, `ModelConfig`, `NewModelConfig`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `modelProviderEnum` and `modelConfigs` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema unit tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0011_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, enum, defaults, and foreign keys**

---

### Task 3: Comprehensive Live PostgreSQL Integration & Cascade Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for model configuration insertion and `is_default: true` natural default**
- [ ] **Step 2: Add live DB test for multiple models per repo and custom providers**
- [ ] **Step 3: Add live DB test for `onDelete: "cascade"` when parent repo is deleted**
- [ ] **Step 4: Run `bun test` and `bun run typecheck`**
