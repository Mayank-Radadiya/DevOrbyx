import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { assertNonProductionDatabaseIsolation } from "./nonprod-db-guard";
import * as schema from "./schema";

// Serverless-safe pool sizing: many horizontally scaled functions × small
// per-instance pools stays far below the database's max_connections.
// Override via DATABASE_POOL_MAX in serverful prod; keep small on Vercel.
const POOL_MAX = Number(process.env.DATABASE_POOL_MAX ?? 10) || 10;
const IDLE_TIMEOUT_SEC = 20;
const poolMethods = new Set([
  "begin",
  "file",
  "largeObject",
  "listen",
  "notify",
  "reserve",
  "subscribe",
  "unsafe",
]);

function guardPendingQuery(result: unknown, checkEnvironment: () => void): unknown {
  if (!(result instanceof Promise) || !("execute" in result)) return result;

  // Postgres.js queries can be built, chained, and submitted later. Keep the original
  // query object so chaining and cursor iteration retain the execution guards.
  let submitted = false;
  for (const key of ["then", "catch", "finally", "execute", "forEach"]) {
    const run: unknown = Reflect.get(result, key);
    if (typeof run !== "function") continue;
    Object.defineProperty(result, key, {
      configurable: true,
      writable: true,
      value: (...args: unknown[]) => {
        if (!submitted) {
          checkEnvironment();
          submitted = true;
        }
        return Reflect.apply(run, result, args);
      },
    });
  }
  return result;
}

function createConnection(
  key: "DATABASE_URL" | "DATABASE_READ_URL",
  url: string,
  target: ReturnType<typeof assertNonProductionDatabaseIsolation>,
  checkEnvironment: () => void
): postgres.Sql {
  let connection: postgres.Sql;
  try {
    connection = postgres(url, {
      // Pin the validated authority so PostgreSQL driver defaults such as PGPORT cannot alter it.
      ...target,
      prepare: false, // Required behind transaction-mode poolers (PgBouncer / Supavisor)
      max: POOL_MAX,
      idle_timeout: IDLE_TIMEOUT_SEC, // Drop stale connections from sleeping containers
      connect_timeout: 10,
    });
  } catch (error) {
    if (!target) throw error;
    throw new Error(`${key} could not initialize its isolated PostgreSQL pool.`);
  }

  // Postgres.js opens sockets lazily. Check at the call sites that can consume a pool.
  return new Proxy(connection, {
    apply(sql, receiver, args) {
      checkEnvironment();
      return guardPendingQuery(Reflect.apply(sql, receiver, args), checkEnvironment);
    },
    get(sql, key, receiver) {
      const method: unknown = Reflect.get(sql, key, receiver);
      if (typeof key !== "string" || !poolMethods.has(key) || typeof method !== "function") {
        return method;
      }
      return new Proxy(method, {
        apply(fn, caller, args) {
          checkEnvironment();
          return guardPendingQuery(Reflect.apply(fn, caller, args), checkEnvironment);
        },
      });
    },
  });
}

function createPools(target: ReturnType<typeof assertNonProductionDatabaseIsolation>) {
  const primaryUrl =
    process.env.DATABASE_URL || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";
  // Read replica falls back to the primary when no replica is provisioned (local dev).
  const readUrl = process.env.DATABASE_READ_URL || primaryUrl;

  function checkEnvironment(): void {
    const current = assertNonProductionDatabaseIsolation(process.env);
    if (Boolean(current) !== Boolean(target)) {
      throw new Error("VERCEL_ENV or VERCEL changed after DB pool creation. Restart the process.");
    }
    if (!current) return;
    if (process.env.DATABASE_URL !== primaryUrl) {
      throw new Error("DATABASE_URL changed after DB pool creation. Restart the process.");
    }
    if (process.env.DATABASE_READ_URL !== readUrl) {
      throw new Error("DATABASE_READ_URL changed after DB pool creation. Restart the process.");
    }
  }

  const primary = createConnection("DATABASE_URL", primaryUrl, target, checkEnvironment);
  const read =
    readUrl === primaryUrl
      ? primary
      : createConnection("DATABASE_READ_URL", readUrl, target, checkEnvironment);
  return { primary, read, checkEnvironment };
}

const globalForDb = globalThis as unknown as {
  devorbyxPools?: ReturnType<typeof createPools>;
};

const cachedPools = globalForDb.devorbyxPools;
const pools = cachedPools ?? createPools(assertNonProductionDatabaseIsolation(process.env));
cachedPools?.checkEnvironment();

if (process.env.NODE_ENV !== "production") {
  globalForDb.devorbyxPools = pools;
}

export const client = pools.primary;
export const readClient = pools.read;
export const db = drizzle(client, { schema });
export const readDb = drizzle(readClient, { schema });
export { schema };
export * from "./schema";
export * from "./queries/user-stats";
export * from "./queries/audit-export";
