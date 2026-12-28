import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { runMigrations } from "../src/migrate";

describe("Database Migration Reversibility Suite (Check 1)", () => {
  const scratchDbName = `devorbyx_rollback_test_${Date.now()}`;
  const baseConnStr =
    process.env.DATABASE_URL && !process.env.DATABASE_URL.includes("******")
      ? process.env.DATABASE_URL
      : "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";
  let adminConnStr = "";
  let scratchConnStr = "";
  try {
    const adminConnUrl = new URL(baseConnStr);
    const scratchConnUrl = new URL(baseConnStr);
    scratchConnUrl.pathname = `/${scratchDbName}`;
    adminConnStr = adminConnUrl.toString();
    scratchConnStr = scratchConnUrl.toString();
  } catch {
    // URL parsing failed
  }

  it("successfully performs forward -> rollback -> forward migration cycle", async () => {
    if (!adminConnStr) {
      console.warn("Invalid DB connection string. Skipping live migration test.");
      return;
    }
    const adminSql = postgres(adminConnStr, { max: 1, connect_timeout: 1 });
    try {
      await adminSql`SELECT 1`;
    } catch {
      console.warn("Postgres database is not reachable. Skipping live migration test.");
      await adminSql.end({ timeout: 0 });
      return;
    }

    try {
      // 1. Create fresh scratch test database
      await adminSql.unsafe(`DROP DATABASE IF EXISTS ${scratchDbName};`);
      await adminSql.unsafe(`CREATE DATABASE ${scratchDbName};`);

      // 2. Migrate Forward: 0000 -> 0016
      await runMigrations(scratchConnStr);

      const scratchSql = postgres(scratchConnStr, { max: 1, prepare: false });

      // Verify all public tables exist
      const initialTables = await scratchSql`
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name != '__drizzle_migrations'
        ORDER BY table_name;
      `;
      expect(initialTables.length).toBeGreaterThanOrEqual(20);

      // 3. Rollback: Apply .down.sql in reverse order (0020 -> 0000)
      const rollbacksDir = path.resolve(import.meta.dir, "../src/migrations/rollbacks");
      const rollbackFiles = fs
        .readdirSync(rollbacksDir)
        .filter((f) => f.endsWith(".down.sql"))
        .sort()
        .reverse();

      expect(rollbackFiles.length).toBeGreaterThanOrEqual(18);

      for (const file of rollbackFiles) {
        const fullPath = path.join(rollbacksDir, file);
        const sqlContent = fs.readFileSync(fullPath, "utf-8");
        const statements = sqlContent
          .split("--> statement-breakpoint")
          .map((s) => s.trim())
          .filter((s) => s.length > 0);

        for (const statement of statements) {
          await scratchSql.unsafe(statement);
        }
      }

      // Verify all custom tables have been dropped
      const remainingTables = await scratchSql`
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name != '__drizzle_migrations';
      `;
      expect(remainingTables.length).toBe(0);

      // Verify drizzle migration tracking table and schema can be cleared or reset
      await scratchSql.unsafe(`DROP SCHEMA IF EXISTS "drizzle" CASCADE;`);
      await scratchSql.unsafe(`DROP TABLE IF EXISTS "public"."__drizzle_migrations" CASCADE;`);
      await scratchSql.end();

      // 4. Migrate Forward again: Confirm migrations can cleanly re-run from 0
      await runMigrations(scratchConnStr);

      const verifySql = postgres(scratchConnStr, { max: 1, prepare: false });
      const reAppliedTables = await verifySql`
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name != '__drizzle_migrations'
        ORDER BY table_name;
      `;
      expect(reAppliedTables.length).toBe(initialTables.length);
      await verifySql.end();
    } finally {
      // 5. Terminate connections and cleanup scratch database
      await adminSql.unsafe(`
        SELECT pg_terminate_backend(pid) 
        FROM pg_stat_activity 
        WHERE datname = '${scratchDbName}' AND pid <> pg_backend_pid();
      `);
      await adminSql.unsafe(`DROP DATABASE IF EXISTS ${scratchDbName};`);
      await adminSql.end();
    }
  }, 30000);
});
