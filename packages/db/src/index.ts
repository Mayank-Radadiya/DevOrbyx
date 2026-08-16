import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString =
  process.env.DATABASE_URL || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";

// Prevent multiple connection instances during development hot reload
const globalForDb = globalThis as unknown as {
  conn: postgres.Sql | undefined;
};

// Set prepare: false for transaction-mode PgBouncer compatibility
export const client = globalForDb.conn ?? postgres(connectionString, { prepare: false });
if (process.env.NODE_ENV !== "production") {
  globalForDb.conn = client;
}

export const db = drizzle(client, { schema });
export { schema };
export * from "./schema";
