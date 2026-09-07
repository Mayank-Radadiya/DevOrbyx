import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

// Serverless-safe pool sizing: many horizontally scaled functions × small
// per-instance pools stays far below the database's max_connections.
// Override via DATABASE_POOL_MAX in serverful prod; keep small on Vercel.
const POOL_MAX = Number(process.env.DATABASE_POOL_MAX ?? 10) || 10;
const IDLE_TIMEOUT_SEC = 20;

function createConnection(url: string) {
  return postgres(url, {
    prepare: false, // Required behind transaction-mode poolers (PgBouncer / Supavisor)
    max: POOL_MAX,
    idle_timeout: IDLE_TIMEOUT_SEC, // Drop stale connections from sleeping containers
    connect_timeout: 10,
  });
}

const primaryUrl =
  process.env.DATABASE_URL || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";
// Read replica falls back to the primary when no replica is provisioned (local dev).
const readUrl = process.env.DATABASE_READ_URL || primaryUrl;

const globalForDb = globalThis as unknown as {
  conn?: postgres.Sql;
  readConn?: postgres.Sql;
};

export const client = globalForDb.conn ?? createConnection(primaryUrl);
// Reuse the primary pool when no distinct replica is configured.
export const readClient =
  globalForDb.readConn ?? (readUrl === primaryUrl ? client : createConnection(readUrl));

if (process.env.NODE_ENV !== "production") {
  globalForDb.conn = client;
  globalForDb.readConn = readClient;
}

export const db = drizzle(client, { schema });
export const readDb = drizzle(readClient, { schema });
export { schema };
export * from "./schema";
export * from "./queries/user-stats";
export * from "./queries/audit-export";
