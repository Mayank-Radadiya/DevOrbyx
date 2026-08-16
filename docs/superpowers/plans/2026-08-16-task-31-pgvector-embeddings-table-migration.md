# Task 31: pgvector Embeddings Table Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Define and execute the database migration for the pgvector `embeddings` table in Drizzle ORM and PostgreSQL with HNSW similarity-search index.

**Architecture:** Append `chunkTypeEnum` and `embeddings` table definition in `apps/web/src/db/schema.ts` with 1536-dimensional vector column and HNSW index. Generate migration SQL, apply to local Postgres, and verify vector insertion and cascading deletion.

**Tech Stack:** Next.js, Drizzle ORM, PostgreSQL (`postgres.js`, `pgvector`), Bun Test.

**Spec:** Task 31 — Create pgvector embeddings table migration brief.

## Global Constraints

- Schema location: `/apps/web/src/db/schema.ts`
- UUID Primary Key: `gen_random_uuid()`
- Enum: `chunk_type` (`'code'`, `'issue'`, `'pr'`, `'commit'`, `'doc'`)
- Vector column: `vector("embedding", { dimensions: 1536 })` Not Null
- Index: HNSW index on `embedding` with `vector_cosine_ops`
- Foreign Key: `repo_id` -> `repos.id` (`cascade`).

---

### Task 1: Update Drizzle Schema with Embeddings Table, Enum & HNSW Index

**Files:**

- Modify: `apps/web/src/db/schema.ts`
- Modify: `apps/web/tests/db.test.ts`

**Interfaces:**

- Produces: `chunkTypeEnum`, `embeddings`, `ChunkType`, `Embedding`, `NewEmbedding`

- [ ] **Step 1: Write failing unit test in `apps/web/tests/db.test.ts`**
- [ ] **Step 2: Run `bun test` to confirm test failure**
- [ ] **Step 3: Implement `chunkTypeEnum` and `embeddings` table in `apps/web/src/db/schema.ts`**
- [ ] **Step 4: Run `bun test` to verify schema unit tests pass**

---

### Task 2: Generate and Apply Database Migration

**Files:**

- Create: `apps/web/src/db/migrations/0013_*.sql` (generated via drizzle-kit)

- [ ] **Step 1: Run `bun run db:generate` in `apps/web`**
- [ ] **Step 2: Run `bun run db:migrate` in `apps/web`**
- [ ] **Step 3: Verify migration file contains correct DDL, vector(1536), HNSW index, and foreign keys**

---

### Task 3: Comprehensive Live PostgreSQL Integration & Cascade Verification

**Files:**

- Modify: `apps/web/tests/db.test.ts`

- [ ] **Step 1: Add live DB test for vector insertion with 1536-dimensional array**
- [ ] **Step 2: Add live DB test for all chunk types and JSONB metadata**
- [ ] **Step 3: Add live DB test for `onDelete: "cascade"` when parent repo is deleted**
- [ ] **Step 4: Run `bun test` and `bun run typecheck`**
