# Task 30: BYOK Keys Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `byok_keys` table in Drizzle ORM and PostgreSQL to securely map organization BYOK model providers to external vault secret identifiers.

**Architecture:** Append `byokKeys` table definition in `apps/web/src/db/schema.ts` referencing `orgs`, `users`, and reusing `modelProviderEnum`. Generate migration SQL, apply to local Postgres, and verify defaults, key rotation flexibility, and cascading deletion.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`), Bun Test.

**Spec:** Task 30 — Create byok_keys table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- UUID Primary Key: `gen_random_uuid()`
- Provider Enum: Reuses `modelProviderEnum` (`'anthropic'`, `'openai'`, `'google'`, `'custom'`)
- Column Types: `text` for `vault_secret_path`, `boolean` for `is_active` default `true`, `timestamp` with timezone for `created_at` and `updated_at`.
- Foreign Keys: `org_id` -> `orgs.id` (`cascade`), `created_by_user_id` -> `users.id` (`set null`).

---

### Task 1: Update Drizzle Schema with BYOK Keys Table

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `byokKeys`, `ByokKey`, `NewByokKey`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `byokKeys` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema unit tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0012_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, column types, defaults, and foreign keys**

---

### Task 3: Comprehensive Live PostgreSQL Integration & Cascade Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for BYOK key insertion and `is_active: true` natural default**
- [ ] **Step 2: Add live DB test for key rotation (multiple keys per provider for same org)**
- [ ] **Step 3: Add live DB test for `onDelete: "set null"` when creator user is deleted**
- [ ] **Step 4: Add live DB test for `onDelete: "cascade"` when parent org is deleted**
- [ ] **Step 5: Run `bun test` and `bun run typecheck`**
