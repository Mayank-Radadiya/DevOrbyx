import { describe, expect, it, beforeEach, afterEach } from "bun:test";
import {
  getCache,
  setCache,
  invalidateCache,
  invalidateCachePrefix,
  setCacheRedisClientForTesting,
  type CacheRedisClient,
} from "../src/lib/redis-cache";

/**
 * Minimal in-memory Redis double implementing the narrow command surface the
 * cache wrapper uses (GET / SET EX / DEL / SCAN). Records issued commands so
 * tests can assert on serialization and TTL arguments.
 */
function makeFakeRedis(): CacheRedisClient & {
  store: Map<string, string>;
  commands: string[];
  failNext: { get: boolean; set: boolean; del: boolean; scan: boolean };
} {
  const store = new Map<string, string>();
  const commands: string[] = [];
  const failNext = { get: false, set: false, del: false, scan: false };
  const guard = async <T>(cmd: keyof typeof failNext, value: () => T): Promise<T> => {
    commands.push(cmd.toUpperCase());
    if (failNext[cmd]) throw new Error(`Connection timeout on ${cmd}`);
    return value();
  };
  return {
    store,
    commands,
    failNext,
    async get(key) {
      return guard("get", () => store.get(key) ?? null);
    },
    async set(key, value, _mode, ttl) {
      return guard("set", () => {
        expect(_mode).toBe("EX");
        expect(typeof ttl).toBe("number");
        store.set(key, value);
        return "OK";
      });
    },
    async del(...keys) {
      return guard("del", () => {
        let removed = 0;
        for (const key of keys) {
          if (store.delete(key)) removed++;
        }
        return removed;
      });
    },
    async scan(cursor, ...args) {
      return guard("scan", () => {
        const matchIdx = args.indexOf("MATCH");
        const pattern = matchIdx >= 0 ? String(args[matchIdx + 1]) : "*";
        const regex = new RegExp(`^${pattern.replace(/\*/g, ".*")}$`);
        const keys = [...store.keys()].filter((k) => regex.test(k));
        return ["0", keys] as [string, string[]];
      });
    },
  };
}

describe("Task 106: Redis cache wrapper", () => {
  beforeEach(() => {
    setCacheRedisClientForTesting(null);
  });

  // bun shares module state across files in one process — never leak a fake
  // client into later test files
  afterEach(() => {
    setCacheRedisClientForTesting(null);
  });

  describe("getCache / setCache", () => {
    it("returns null when no Redis client is available (fail-open to DB path)", async () => {
      await setCache("k", { a: 1 }, 60); // must not throw
      expect(await getCache("k")).toBeNull();
    });

    it("round-trips typed JSON payloads through Redis with an EX TTL", async () => {
      const redis = makeFakeRedis();
      setCacheRedisClientForTesting(redis);

      await setCache("user:1:memberships", [{ orgId: "o1", role: "owner" }], 300);

      expect(redis.commands).toContain("SET");
      expect(await getCache<{ orgId: string; role: string }[]>("user:1:memberships")).toEqual([
        { orgId: "o1", role: "owner" },
      ]);
    });

    it("revives ISO-8601 strings written from Date objects back into Dates (Drizzle rows)", async () => {
      const redis = makeFakeRedis();
      setCacheRedisClientForTesting(redis);

      const at = new Date("2026-08-24T10:00:00.000Z");
      await setCache("row", { createdAt: at }, 60);

      const raw = JSON.parse(redis.store.get("row")!);
      expect(typeof raw.createdAt).toBe("string");

      const revived = await getCache<{ createdAt: Date }>("row");
      expect(revived?.createdAt instanceof Date).toBe(true);
      expect((revived!.createdAt as Date).toISOString()).toBe("2026-08-24T10:00:00.000Z");
    });

    it("returns null for a cache miss", async () => {
      setCacheRedisClientForTesting(makeFakeRedis());
      expect(await getCache("missing-key")).toBeNull();
    });

    it("getCache fails open: returns null instead of throwing on Redis errors", async () => {
      const redis = makeFakeRedis();
      redis.failNext.get = true;
      setCacheRedisClientForTesting(redis);
      expect(await getCache("k")).toBeNull();
    });

    it("setCache swallows Redis errors so mutations never hard-fail on write-through", async () => {
      const redis = makeFakeRedis();
      redis.failNext.set = true;
      setCacheRedisClientForTesting(redis);
      await expect(setCache("k", { a: 1 }, 60)).resolves.toBeUndefined();
    });
  });

  describe("invalidateCache", () => {
    it("deletes the exact key", async () => {
      const redis = makeFakeRedis();
      setCacheRedisClientForTesting(redis);
      await setCache("user:9:memberships", [], 300);

      await invalidateCache("user:9:memberships");

      expect(redis.commands).toContain("DEL");
      expect(await getCache("user:9:memberships")).toBeNull();
    });

    it("is blocking: rethrows Redis failures so mutations can surface them", async () => {
      const redis = makeFakeRedis();
      redis.failNext.del = true;
      setCacheRedisClientForTesting(redis);
      await expect(invalidateCache("k")).rejects.toThrow("Connection timeout on del");
    });
  });

  describe("invalidateCachePrefix", () => {
    it("SCANs and deletes every key under the prefix", async () => {
      const redis = makeFakeRedis();
      setCacheRedisClientForTesting(redis);
      await setCache("org:a:features", { x: true }, 900);
      await setCache("org:b:features", { x: false }, 900);
      await setCache("user:1:memberships", [], 300);

      await invalidateCachePrefix("org:");

      expect(redis.commands).toContain("SCAN");
      expect(await getCache("org:a:features")).toBeNull();
      expect(await getCache("org:b:features")).toBeNull();
      // Unrelated namespace untouched
      expect(await getCache<{ length: number }>("user:1:memberships")).toEqual([]);
    });

    it("completes cleanly when no keys match", async () => {
      setCacheRedisClientForTesting(makeFakeRedis());
      await expect(invalidateCachePrefix("nothing:here:")).resolves.toBeUndefined();
    });

    it("rethrows scan failures (invalidation must be observable)", async () => {
      const redis = makeFakeRedis();
      redis.failNext.scan = true;
      setCacheRedisClientForTesting(redis);
      await expect(invalidateCachePrefix("org:")).rejects.toThrow("Connection timeout on scan");
    });
  });
});
