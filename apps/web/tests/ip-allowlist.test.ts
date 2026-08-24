import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { setCacheRedisClientForTesting, type CacheRedisClient } from "../src/lib/redis-cache";
import {
  getCachedIpAllowlist,
  getOrgIdBySlug,
  isValidUuid,
  orgIdBySlugCacheKey,
  orgIpAllowlistCacheKey,
  selfLockoutError,
} from "../src/lib/ip-allowlist";

const ORG_ID = "123e4567-e89b-12d3-a456-426614174000";

function makeFakeRedis(store: Map<string, string>): CacheRedisClient {
  return {
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async set(key: string, value: string) {
      store.set(key, value);
      return "OK";
    },
    async del(...keys: string[]) {
      keys.forEach((k) => store.delete(k));
      return keys.length;
    },
    async scan(): Promise<[string | number, string[]]> {
      return ["0", [...store.keys()]];
    },
  };
}

describe("Task 119: IP allowlist support lib", () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    setCacheRedisClientForTesting(makeFakeRedis(store));
  });

  afterEach(() => {
    setCacheRedisClientForTesting(null);
  });

  describe("cache keys", () => {
    it("follows the org:{orgId}:ips convention", () => {
      expect(orgIpAllowlistCacheKey(ORG_ID)).toBe(`org:${ORG_ID}:ips`);
    });

    it("keys slug resolution separately", () => {
      expect(orgIdBySlugCacheKey("acme")).toBe("org-slug:acme:id");
    });
  });

  describe("isValidUuid", () => {
    it("accepts v4 uuids and rejects junk", () => {
      expect(isValidUuid(ORG_ID)).toBe(true);
      expect(isValidUuid("../etc/passwd")).toBe(false);
      expect(isValidUuid("not-a-uuid")).toBe(false);
    });
  });

  describe("selfLockoutError (first-rule guard)", () => {
    it("allows the first rule when the saver's IP is inside it", () => {
      expect(selfLockoutError(0, "192.168.1.50", "192.168.1.0/24")).toBeNull();
      expect(selfLockoutError(0, "::ffff:10.0.0.5", "10.0.0.5/32")).toBeNull();
    });

    it("blocks the first rule when the saver's IP is outside it", () => {
      const err = selfLockoutError(0, "203.0.113.9", "192.168.1.0/24");
      expect(err).toContain("203.0.113.9");
      expect(err).toContain("192.168.1.0/24");
    });

    it("never blocks once rules already exist", () => {
      expect(selfLockoutError(3, "203.0.113.9", "192.168.1.0/24")).toBeNull();
    });
  });

  describe("getCachedIpAllowlist", () => {
    it("serves a warm cache without touching the database", async () => {
      await import("../src/lib/redis-cache").then(({ setCache }) =>
        setCache(orgIpAllowlistCacheKey(ORG_ID), ["10.0.0.0/8"], 300)
      );
      expect(await getCachedIpAllowlist(ORG_ID)).toEqual(["10.0.0.0/8"]);
    });
  });

  describe("getOrgIdBySlug", () => {
    it("serves a warm slug mapping without touching the database", async () => {
      await import("../src/lib/redis-cache").then(({ setCache }) =>
        setCache(orgIdBySlugCacheKey("acme"), ORG_ID, 300)
      );
      expect(await getOrgIdBySlug("acme")).toBe(ORG_ID);
    });
  });
});
