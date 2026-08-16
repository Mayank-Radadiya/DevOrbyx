# Task 32: Notifications Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the `notifications` table in Drizzle ORM and PostgreSQL with compound index on `(user_id, is_read, created_at)`.

**Architecture:** Append `notificationTypeEnum` and `notifications` table definition in `apps/web/src/db/schema.ts` referencing `users`, `orgs`, and `runs`. Generate migration SQL, apply to local Postgres, and verify defaults, compound indexing, and cascading deletion.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`), Bun Test.

**Spec:** Task 32 — Create notifications table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- UUID Primary Key: `gen_random_uuid()`
- Enum: `notification_type` (`'approval_requested'`, `'budget_exceeded'`, `'run_completed'`, `'run_failed'`, `'takeover'`, `'clarifying_question'`)
- Column Types: `text` for `title`, `body`, `link` (nullable), `boolean` for `is_read` default `false`, `timestamp` with timezone for `created_at`.
- Index: Compound index on `(user_id, is_read, created_at)`
- Foreign Keys: `user_id` -> `users.id` (`cascade`), `org_id` -> `orgs.id` (`cascade`), `related_run_id` -> `runs.id` (`cascade`).

---

### Task 1: Update Drizzle Schema with Notifications Table & Enum

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `notificationTypeEnum`, `notifications`, `NotificationType`, `Notification`, `NewNotification`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `notificationTypeEnum` and `notifications` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema unit tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0014_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, enum, compound index, defaults, and foreign keys**

---

### Task 3: Comprehensive Live PostgreSQL Integration & Cascade Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for notification insertion and `is_read: false` natural default**
- [ ] **Step 2: Add live DB test for all notification types, deep link, and related run associations**
- [ ] **Step 3: Add live DB test for `onDelete: "cascade"` when user, org, or run is deleted**
- [ ] **Step 4: Run `bun test` and `bun run typecheck`**
