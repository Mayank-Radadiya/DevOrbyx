# Task 22: Issues Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `issues` table in Drizzle ORM and PostgreSQL.

**Architecture:** Add `issueStateEnum` and `issues` table definition to `apps/web/src/db/schema.ts` with cascading foreign keys to `repos.id`, integer `github_issue_number`, compound unique constraint on `(repo_id, github_issue_number)`, and JSONB columns for `labels` (default `'[]'::jsonb`) and `ai_triage`. Generate migration SQL via Drizzle Kit, apply to local Postgres, and verify with unit tests and live constraint integration tests.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`), `@devorbyx/shared-types`, `drizzle-kit`, Bun Test.

**Spec:** Task 22 — Create issues table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- Environment: Next.js (`/apps/web`) with Bun
- UUID Primary Key: `gen_random_uuid()`
- Timestamps: `timestamp with time zone`, `defaultNow().notNull()`
- Foreign Key: `repo_id` references `repos.id` with `onDelete: 'cascade'`
- Enum: `issue_state` ('open', 'closed')
- Compound Unique: `(repo_id, github_issue_number)`

---

### Task 1: Update Drizzle Schema with Issues Table & Issue State Enum

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `issues`, `issueStateEnum`, `Issue`, `NewIssue`, `IssueState`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `issueStateEnum` and `issues` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0004_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, enum, compound unique constraint, and foreign key**

---

### Task 3: Comprehensive Live PostgreSQL Integration & Constraint Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for issue insertion with defaults (empty body, default open state, labels array)**
- [ ] **Step 2: Add live DB test for compound unique constraint rejection on `(repo_id, github_issue_number)`**
- [ ] **Step 3: Add live DB test for repo-scoped issue numbers (same issue number across different repos)**
- [ ] **Step 4: Add live DB test for `ai_triage` JSONB metadata persistence**
- [ ] **Step 5: Add live DB test for cascade delete on parent `repo`**
- [ ] **Step 6: Run `bun test` and `bun run typecheck`**
