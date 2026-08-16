# Task 33: Lock in Drizzle ORM as Schema/RBAC Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Standardize strictly on Drizzle ORM across the whole codebase, defining explicit `relations()` between `orgs`, `users`, `org_memberships`, and all schema tables, and exporting `drizzle-zod` inferred insert/select schemas for end-to-end type safety in RBAC checks.

**Architecture:** Update `apps/web/src/db/schema.ts` to add explicit Drizzle `relations()` for all entities and export `createInsertSchema`/`createSelectSchema` Zod validators. Update `@devorbyx/db` to reflect the locked-in Drizzle architecture. Add comprehensive unit and relational query tests.

**Tech Stack:** Next.js, Drizzle ORM (`drizzle-orm`, `drizzle-zod`, `zod`), PostgreSQL (`postgres.js`), Bun Test.

**Spec:** Task 33 — Lock in Drizzle ORM as the schema/RBAC foundation brief.

## Global Constraints

- No new tables or database migrations (pure code-level foundation).
- Explicit `relations()` for all tables (`orgs`, `users`, `orgMemberships`, `repos`, `issues`, `runs`, `agentEventLogs`, `runSnapshots`, `noGoZones`, `blastRadiusRules`, `budgetCaps`, `modelConfigs`, `byokKeys`, `embeddings`, `notifications`).
- `drizzle-zod` insert/select schema exports and Zod role enums.

---

### Task 1: Write Failing Tests for Relations and Drizzle-Zod Schemas

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add unit tests in `apps/web/tests/db.test.ts` checking relations exports and Zod schema validation**
- [ ] **Step 2: Run `bun test` to confirm test failure**

---

### Task 2: Implement Relations & Drizzle-Zod Schemas in Schema File

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `packages/db/src/index.ts`
- Modify: `packages/db/README.md`

- [ ] **Step 1: Add `relations` and `drizzle-zod` imports to `apps/web/src/db/schema.ts`**
- [ ] **Step 2: Define and export all table `relations()` in `apps/web/src/db/schema.ts`**
- [ ] **Step 3: Define and export all `createInsertSchema`/`createSelectSchema` Zod validators and types in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Update `packages/db` to document and re-export schema types**
- [ ] **Step 5: Run `bun test` to verify unit tests pass**

---

### Task 3: Relational Query & RBAC Type-Safety Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB tests using Drizzle Relational Queries (`db.query.orgs.findFirst`, `db.query.users.findFirst`, etc.)**
- [ ] **Step 2: Add validation tests for `insertOrgMembershipSchema` rejecting invalid roles (e.g. 'superadmin') and validating valid roles ('owner', 'maintainer', 'contributor', 'viewer')**
- [ ] **Step 3: Run `bun run typecheck` and `bun test` across monorepo**
