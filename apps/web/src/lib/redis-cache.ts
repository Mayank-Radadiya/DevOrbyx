import { Redis } from "ioredis";

/**
 * Redis cache-aside utility (Task 106).
 *
 * Contract:
 * - Reads (`getCache`) and writes (`setCache`) fail open: any Redis error is
 *   logged and treated as a cache miss, so callers fall back to direct DB
 *   queries instead of hard-failing during a Redis outage.
 * - Invalidation (`invalidateCache` / `invalidateCachePrefix`) is blocking and
 *   rethrows on failure so permission-critical mutations (role changes, member
 *   removal) surface the error instead of silently serving stale access rights.
 * - Values are JSON-serialized; ISO-8601 timestamps are revived back into
 *   `Date` instances on read so Drizzle rows survive a round trip.
 */

/** Narrow command surface the wrapper relies on (satisfied by ioredis). */
export interface CacheRedisClient {
  get(key: string): Promise<string | null>;
  set(
    key: string,
    value: string,
    mode: "EX",
    ttlSeconds: number,
    condition?: "NX"
  ): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  scan(cursor: string | number, ...args: (string | number)[]): Promise<[string | number, string[]]>;
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const SCAN_BATCH_SIZE = 100;
const DEL_CHUNK_SIZE = 250;

let redisClient: CacheRedisClient | null = null;
let redisInitialized = false;

/**
 * Sets a custom Redis client (used for testing).
 */
export function setCacheRedisClientForTesting(client: CacheRedisClient | null): void {
  redisClient = client;
  redisInitialized = client !== null;
}

/**
 * Lazily retrieves or initializes a shared Redis client instance.
 * Mirrors the aggressive timeout configuration used by the rate limiter so a
 * slow Redis never stalls request handling.
 */
export function getCacheRedisClient(): CacheRedisClient | null {
  if (redisClient !== null) {
    return redisClient;
  }

  if (process.env.DISABLE_REDIS_CACHE === "true") {
    return null;
  }

  // In test environment, default to no cache unless explicitly provided
  if (process.env.NODE_ENV === "test" && !process.env.REDIS_URL && !process.env.TEST_WITH_REDIS) {
    return null;
  }

  if (!redisInitialized) {
    const url = process.env.REDIS_URL || "redis://localhost:6379";
    try {
      redisClient = new Redis(url, {
        connectTimeout: 500,
        lazyConnect: true,
        maxRetriesPerRequest: 0,
        enableOfflineQueue: false,
        retryStrategy: () => null,
      }) as unknown as CacheRedisClient;

      (redisClient as unknown as Redis).on("error", () => {
        // Suppress noisy unhandled errors; reads/writes fail open individually
      });
    } catch {
      redisClient = null;
    }
    redisInitialized = true;
  }

  return redisClient;
}

/** Connects a lazy Redis client before issuing commands with offline queuing disabled. */
export async function ensureCacheRedisConnected(client: CacheRedisClient): Promise<void> {
  const status = (client as unknown as { status?: string }).status;
  if (
    status !== undefined &&
    status !== "ready" &&
    status !== "connecting" &&
    status !== "connect"
  ) {
    await (client as unknown as Redis).connect();
  }
}

function reviveDates(_key: string, value: unknown): unknown {
  if (typeof value === "string" && ISO_DATE_REGEX.test(value)) {
    return new Date(value);
  }
  return value;
}

/**
 * Reads a JSON-serialized value from the cache.
 * Returns `null` on a miss or on any Redis failure (fail open to primary DB).
 */
export async function getCache<T>(key: string): Promise<T | null> {
  const client = getCacheRedisClient();
  if (!client) return null;

  try {
    await ensureCacheRedisConnected(client);
    const raw = await client.get(key);
    if (raw === null || raw === undefined) return null;
    return JSON.parse(raw, reviveDates) as T;
  } catch (error) {
    console.warn(
      `[RedisCache] get failed for "${key}":`,
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

/**
 * Writes a JSON-serialized value with a strict TTL. Failures are logged and
 * swallowed: a missed cache write only costs a future DB read.
 */
export async function setCache<T>(key: string, data: T, ttlSeconds: number): Promise<void> {
  const client = getCacheRedisClient();
  if (!client) return;

  try {
    await ensureCacheRedisConnected(client);
    await client.set(key, JSON.stringify(data), "EX", ttlSeconds);
  } catch (error) {
    console.warn(
      `[RedisCache] set failed for "${key}":`,
      error instanceof Error ? error.message : error
    );
  }
}

/**
 * Deletes a single cached key.
 * Blocking: rethrows on Redis failure so mutations can treat invalidation as
 * part of the write path (stale permission data must not survive silently).
 */
export async function invalidateCache(key: string): Promise<void> {
  const client = getCacheRedisClient();
  if (!client) return;

  try {
    await ensureCacheRedisConnected(client);
    await client.del(key);
  } catch (error) {
    console.error(
      `[RedisCache] CRITICAL: invalidation failed for "${key}" — stale data may be served:`,
      error instanceof Error ? error.message : error
    );
    throw error;
  }
}

/**
 * Deletes every key beginning with `prefix` using non-blocking SCAN
 * (e.g. `invalidateCachePrefix("org:123:")` clears `org:123:*`).
 * Blocking: rethrows on Redis failure, same contract as {@link invalidateCache}.
 */
export async function invalidateCachePrefix(prefix: string): Promise<void> {
  const client = getCacheRedisClient();
  if (!client) return;

  try {
    await ensureCacheRedisConnected(client);
    let cursor = "0";
    const keys: string[] = [];
    do {
      const [next, batch] = await client.scan(
        cursor,
        "MATCH",
        `${prefix}*`,
        "COUNT",
        SCAN_BATCH_SIZE
      );
      cursor = String(next);
      keys.push(...batch);
    } while (cursor !== "0");

    for (let i = 0; i < keys.length; i += DEL_CHUNK_SIZE) {
      await client.del(...keys.slice(i, i + DEL_CHUNK_SIZE));
    }
  } catch (error) {
    console.error(
      `[RedisCache] CRITICAL: prefix invalidation failed for "${prefix}*" — stale data may be served:`,
      error instanceof Error ? error.message : error
    );
    throw error;
  }
}
