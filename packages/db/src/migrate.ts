import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const MIGRATION_LOCK_ID = 721495123;

const connectionString =
  process.env.DATABASE_URL || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";

export async function runMigrations(targetDatabaseUrl?: string) {
  const isProd = process.env.NODE_ENV === "production" || process.env.ENVIRONMENT === "production";
  const isDirectScriptExecution =
    typeof import.meta !== "undefined" &&
    (import.meta.main || Boolean(process.argv[1]?.includes("migrate.ts")));
  const isCiRunner =
    process.env.CI === "true" ||
    process.env.CI_MIGRATION_RUNNER === "true" ||
    process.env.MIGRATION_RUNNER === "true" ||
    isDirectScriptExecution;

  // Task 185: Enforce migration pipeline lock — never allow serverless instances to run migrations on boot
  if (isProd && !isCiRunner && !targetDatabaseUrl) {
    throw new Error(
      "❌ FATAL: Application boot migrations are strictly forbidden in production! " +
        "Database migrations must be executed exclusively in the dedicated CI/CD pipeline " +
        "(or via 'bun run db:migrate' with CI_MIGRATION_RUNNER=true) to prevent race conditions across serverless instances."
    );
  }

  const connStr = targetDatabaseUrl || connectionString;
  if (isProd && (connStr.includes("localhost") || connStr.includes("127.0.0.1"))) {
    throw new Error("❌ FATAL: Cannot run production migrations against localhost or 127.0.0.1.");
  }

  const sql = postgres(connStr, { max: 1, prepare: false });
  const db = drizzle(sql);

  const migrationsFolder =
    typeof import.meta !== "undefined" && import.meta.dir
      ? path.resolve(import.meta.dir, "migrations")
      : path.resolve(process.cwd(), "packages/db/src/migrations");

  try {
    console.log(`🔒 Acquiring PostgreSQL migration advisory lock (${MIGRATION_LOCK_ID})...`);
    const lockAcquired = await sql`SELECT pg_try_advisory_lock(${MIGRATION_LOCK_ID}) AS acquired;`;
    if (!lockAcquired[0]?.acquired) {
      throw new Error(
        `Failed to acquire migration advisory lock (${MIGRATION_LOCK_ID}). Another migration runner is currently active.`
      );
    }

    console.log("⏳ Initializing required database extensions (pgvector)...");
    await sql`CREATE EXTENSION IF NOT EXISTS vector;`;

    console.log(`⏳ Applying database migrations from: ${migrationsFolder}`);
    await migrate(db, { migrationsFolder });
    console.log("✅ Database migrations applied successfully!");
  } finally {
    try {
      await sql`SELECT pg_advisory_unlock(${MIGRATION_LOCK_ID});`;
    } catch {
      // Ignore unlock failure if connection was interrupted
    }
    await sql.end();
  }
}

if (import.meta.main || process.argv[1]?.includes("migrate.ts")) {
  runMigrations()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      console.error("❌ Migration failed:", err);
      process.exit(1);
    });
}
