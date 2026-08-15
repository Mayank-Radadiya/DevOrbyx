# Design Specification: Task 18 — Create Orgs Table Migration

## 1. Understanding Summary

- **What is being built**:
  - Drizzle ORM integration in `apps/web` with `postgres.js`.
  - Foundational `orgs` table schema in `apps/web/src/db/schema.ts`.
  - Database client connection with connection pooling in `apps/web/src/db/index.ts`.
  - Drizzle config in `apps/web/drizzle.config.ts`.
  - Programmatic migration runner in `apps/web/src/db/migrate.ts`.
  - Migration scripts in `apps/web/package.json` (`db:generate`, `db:migrate`, `db:push`, `db:studio`).
  - Generated initial migration executed against PostgreSQL database.
- **Why it exists**: Top-level tenancy model required for repositories, users, billing, and GitHub App installations.
- **Target Audience**: Web application, background workers, and API services.
- **Key Constraints**: Strict environment variable loading, `timestamptz` timestamps, unique `slug` column, UUID primary key with `gen_random_uuid()`.
- **Explicit Non-goals**: User/repo tables, UI, API routes, pgvector tables.

## 2. Assumptions

1. `DATABASE_URL` is configured in `apps/web/.env.local` or environment with default fallback `postgresql://devorbyx:devorbyx@localhost:5432/devorbyx`.
2. Driver is `postgres.js` (`postgres`).
3. Migrations output to `apps/web/src/db/migrations`.

## 3. Decision Log

| Decision                                              | Alternatives Considered             | Rationale                                                                                      |
| :---------------------------------------------------- | :---------------------------------- | :--------------------------------------------------------------------------------------------- |
| **Drizzle ORM + `postgres.js`**                       | Prisma, Kysely, `pg`                | Lightweight, fast, full TypeScript type safety, optimal Next.js serverless/edge compatibility. |
| **Central Schema in `src/db/schema.ts`**              | Multi-file schema                   | Keeps all entities organized with clean barrel exports.                                        |
| **Global Connection Singleton in `src/db/index.ts`**  | Creating new connection per request | Prevents connection leaks in Next.js development mode.                                         |
| **Programmatic Migration Runner `src/db/migrate.ts`** | CLI only                            | Allows reliable execution during build/CI/container startup.                                   |

## 4. Final Architecture & File Structure

### 4.1 Packages Installed in `apps/web`

- `dependencies`: `drizzle-orm`, `postgres`
- `devDependencies`: `drizzle-kit`

### 4.2 `apps/web/src/db/schema.ts`

Defines `orgs` table and exports inferred types `Org` and `NewOrg`.

### 4.3 `apps/web/src/db/index.ts`

Initializes Drizzle client with cached PostgreSQL connection pool:

```typescript
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString =
  process.env.DATABASE_URL || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";

// Prevent multiple connections during Next.js hot reload in development
const globalForDb = globalThis as unknown as {
  conn: postgres.Sql | undefined;
};

const client = globalForDb.conn ?? postgres(connectionString);
if (process.env.NODE_ENV !== "production") globalForDb.conn = client;

export const db = drizzle(client, { schema });
export { schema };
```

### 4.4 `apps/web/drizzle.config.ts`

```typescript
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx",
  },
});
```

### 4.5 `apps/web/src/db/migrate.ts`

```typescript
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const connectionString =
  process.env.DATABASE_URL || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";

const runMigration = async () => {
  const sql = postgres(connectionString, { max: 1 });
  const db = drizzle(sql);

  console.log("⏳ Running database migrations...");
  await migrate(db, { migrationsFolder: "./src/db/migrations" });
  console.log("✅ Migrations completed successfully!");

  await sql.end();
  process.exit(0);
};

runMigration().catch((err) => {
  console.error("❌ Migration failed:", err);
  process.exit(1);
});
```
