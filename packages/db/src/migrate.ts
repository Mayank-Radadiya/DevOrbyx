import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const connectionString =
  process.env.DATABASE_URL || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";

export async function runMigrations(targetDatabaseUrl?: string) {
  const connStr = targetDatabaseUrl || connectionString;
  const sql = postgres(connStr, { max: 1, prepare: false });
  const db = drizzle(sql);

  const migrationsFolder =
    typeof import.meta !== "undefined" && import.meta.dir
      ? path.resolve(import.meta.dir, "migrations")
      : path.resolve(process.cwd(), "packages/db/src/migrations");

  console.log("⏳ Initializing required database extensions (pgvector)...");
  await sql`CREATE EXTENSION IF NOT EXISTS vector;`;

  console.log(`⏳ Applying database migrations from: ${migrationsFolder}`);
  await migrate(db, { migrationsFolder });
  console.log("✅ Database migrations applied successfully!");

  await sql.end();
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
