# Developer Guide: Extending PostgreSQL & Drizzle ENUMs

This guide establishes the standard development workflow and safety best practices for adding new ENUM values or creating new ENUM types in the DevOrbit database.

---

## 1. Current ENUM Inventory & Growth Profile

| ENUM Name               | Current Values                                          | Growth Risk      | Guidance                                                                      |
| ----------------------- | ------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------- |
| `run_status`            | 21 states (`queued` -> `completed` / `human_takeover`)  | **HIGH**         | Expected to grow as agent workflows, retries, and sub-phases evolve.          |
| `notification_type`     | 6 types (`approval_requested`, `budget_exceeded`, etc.) | **MEDIUM**       | Will expand when multi-channel alerts (Slack, Discord, Email) are introduced. |
| `model_provider`        | `anthropic`, `openai`, `google`, `custom`               | **MEDIUM**       | Will expand when new LLM providers (Mistral, Cohere, Bedrock) are supported.  |
| `budget_cap_type`       | `per_issue`, `per_repo_monthly`, `per_org_monthly`      | **LOW / MEDIUM** | Stable, but could support per-user caps.                                      |
| `org_role`              | `owner`, `maintainer`, `contributor`, `viewer`          | **LOW**          | Standard RBAC hierarchy.                                                      |
| `repo_ingestion_status` | `pending`, `indexing`, `ready`, `error`                 | **LOW**          | Closed lifecycle.                                                             |
| `issue_state`           | `open`, `closed`                                        | **LOW**          | Mirrors GitHub issue states.                                                  |
| `chunk_type`            | `code`, `issue`, `pr`, `commit`, `doc`                  | **LOW**          | Closed indexing categories.                                                   |

---

## 2. Step-by-Step Workflow: Adding a New ENUM Value

### Step 1: Update Drizzle Schema Definition

Locate the `pgEnum` definition in `packages/db/src/schema.ts` and add the new value to the array:

```typescript
// Example: Adding 'mistral' to modelProviderEnum in packages/db/src/schema.ts
export const modelProviderEnum = pgEnum("model_provider", [
  "anthropic",
  "openai",
  "google",
  "custom",
  "mistral", // <--- Added new value
]);
```

### Step 2: Update Shared TypeScript Types

If the ENUM is mirrored in `packages/shared-types/src/index.ts` (such as `RunStatus`, `UserRole`), update the TypeScript type union:

```typescript
// packages/shared-types/src/index.ts
export type ModelProvider = "anthropic" | "openai" | "google" | "custom" | "mistral";
```

### Step 3: Generate the Migration

Run the Drizzle Kit migration generator:

```bash
bun run --filter=@devorbyx/db db:generate
```

Drizzle Kit will generate a new `.sql` file in `packages/db/src/migrations/` containing:

```sql
ALTER TYPE "public"."model_provider" ADD VALUE 'mistral';
```

### Step 4: Create the Matching Rollback File

Under `packages/db/src/migrations/rollbacks/`, create `<migration_name>.down.sql`.

> **PostgreSQL Caveat:** PostgreSQL does not support `ALTER TYPE ... DROP VALUE`.
> To rollback an ENUM addition, use the recreate-and-cast pattern:

```sql
-- Template rollback for dropping an ENUM value:
CREATE TYPE "public"."model_provider_old" AS ENUM('anthropic', 'openai', 'google', 'custom');

ALTER TABLE "model_configs" ALTER COLUMN "provider" TYPE "public"."model_provider_old"
  USING ("provider"::text::"public"."model_provider_old");

ALTER TABLE "byok_keys" ALTER COLUMN "provider" TYPE "public"."model_provider_old"
  USING ("provider"::text::"public"."model_provider_old");

DROP TYPE "public"."model_provider";
ALTER TYPE "public"."model_provider_old" RENAME TO "model_provider";
```

### Step 5: Validate and Apply

```bash
# 1. Verify schema consistency
bun run --filter=@devorbyx/db db:check

# 2. Apply migration locally
bun run --filter=@devorbyx/db db:migrate

# 3. Run test suite
bun run --filter=@devorbyx/db test
```

---

## 3. PostgreSQL 16 Transactional Safety

In PostgreSQL 12+ (DevOrbit runs PostgreSQL 16.15):

- `ALTER TYPE ... ADD VALUE` is **fully transactional** unless executed in a block with newly added values in the same transaction.
- If a migration transaction fails, the added ENUM value is cleanly rolled back with no side effects.

---

## 4. When to Transition from ENUM to Lookup Table

Consider migrating an ENUM to a relational lookup table if:

1. The number of values exceeds **30**.
2. Values need to be dynamically created/managed by end-users or API callers at runtime without schema migrations.
3. Values require rich metadata (e.g. display labels, icons, permission flags, deprecation status).
