import { describe, expect, it, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { setCacheRedisClientForTesting, type CacheRedisClient } from "../src/lib/redis-cache";
import {
  isNetworkDenied,
  orgIdBySlugCacheKey,
  orgIpAllowlistCacheKey,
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

async function warmAllowlist(cidrs: string[]) {
  const { setCache } = await import("../src/lib/redis-cache");
  await setCache(orgIpAllowlistCacheKey(ORG_ID), cidrs, 300);
  // Pre-warm slug mapping so dashboard-path tests never touch the database.
  await setCache(orgIdBySlugCacheKey("acme"), ORG_ID, 300);
}

describe("Task 119: proxy network enforcement (isNetworkDenied)", () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    setCacheRedisClientForTesting(makeFakeRedis(store));
  });

  afterEach(() => {
    setCacheRedisClientForTesting(null);
  });

  function req(path: string, ip = "203.0.113.9") {
    return new NextRequest(`http://localhost:3000${path}`, {
      headers: { "x-forwarded-for": ip },
    });
  }

  it("blocks dashboard requests from IPs outside the allowlist", async () => {
    await warmAllowlist(["192.168.1.0/24"]);
    expect(await isNetworkDenied(req("/dashboard/acme/settings/security"))).toBe(true);
  });

  it("allows dashboard requests from IPs inside the allowlist", async () => {
    await warmAllowlist(["192.168.1.0/24"]);
    expect(await isNetworkDenied(req("/dashboard/acme", "192.168.1.77"))).toBe(false);
  });

  it("treats an empty allowlist as unrestricted", async () => {
    await warmAllowlist([]);
    expect(await isNetworkDenied(req("/dashboard/acme"))).toBe(false);
  });

  it("never enforces on non-tenant paths", async () => {
    await warmAllowlist(["192.168.1.0/24"]);
    expect(await isNetworkDenied(req("/pricing"))).toBe(false);
    expect(await isNetworkDenied(req("/settings/profile"))).toBe(false);
    expect(await isNetworkDenied(req("/api/user/me"))).toBe(false);
  });

  it("evaluates /api/orgs/{orgId} routes against the cached list", async () => {
    await warmAllowlist(["10.0.0.5/32"]);
    expect(await isNetworkDenied(req(`/api/orgs/${ORG_ID}/webhooks`, "10.0.0.5"))).toBe(false);
    expect(await isNetworkDenied(req(`/api/orgs/${ORG_ID}/webhooks`, "10.0.0.6"))).toBe(true);
  });

  it("fails open when the cache layer throws", async () => {
    setCacheRedisClientForTesting({
      async get() {
        throw new Error("redis down");
      },
      async set() {
        throw new Error("redis down");
      },
      async del() {
        throw new Error("redis down");
      },
      async scan(): Promise<[string | number, string[]]> {
        throw new Error("redis down");
      },
    });
    expect(await isNetworkDenied(req("/dashboard/acme"))).toBe(false);
  });
});
