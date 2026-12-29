import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { db } from "../src/db";
import {
  getUserMemberships,
  getUserOrgRole,
  invalidateUserMembershipsCache,
  type UserMembership,
} from "../src/lib/rbac";
import { setCacheRedisClientForTesting, type CacheRedisClient } from "../src/lib/redis-cache";

const USER_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ORG_A = "11111111-1111-1111-1111-111111111111";
const ORG_B = "22222222-2222-2222-2222-222222222222";

const MEMBERSHIP_ROWS: UserMembership[] = [
  { orgId: ORG_A, role: "owner" },
  { orgId: ORG_B, role: "viewer" },
];

/**
 * In-memory Redis double with the narrow surface redis-cache uses.
 * Optionally simulates a hard outage (every command throws).
 */
function makeFakeRedis(opts: { outage?: boolean } = {}): CacheRedisClient & {
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  const fail = () => {
    if (opts.outage) throw new Error("Connection timeout");
  };
  return {
    store,
    async get(key) {
      fail();
      return store.get(key) ?? null;
    },
    async set(key, value) {
      fail();
      store.set(key, value);
      return "OK";
    },
    async del(...keys) {
      fail();
      let removed = 0;
      for (const key of keys) {
        if (store.delete(key)) removed++;
      }
      return removed;
    },
    async scan(cursor, ...args) {
      fail();
      const matchIdx = args.indexOf("MATCH");
      const pattern = matchIdx >= 0 ? String(args[matchIdx + 1]) : "*";
      const regex = new RegExp(`^${pattern.replace(/\*/g, ".*")}$`);
      return ["0", [...store.keys()].filter((k) => regex.test(k))] as [string, string[]];
    },
  };
}

describe("Task 106: cached user memberships", () => {
  let selectCalls = 0;
  let activeSpies: Array<{ mockRestore: () => void }> = [];
  const fakeRedis = makeFakeRedis();

  beforeEach(() => {
    selectCalls = 0;
    fakeRedis.store.clear();
    setCacheRedisClientForTesting(fakeRedis);
    const spy = spyOn(db, "select").mockImplementation(() => {
      selectCalls++;
      // Drizzle-style thenable resolving to the membership rows
      const chain = {
        from: () => chain,
        where: () => chain,
        limit: () => chain,
        then: (resolve?: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve([...MEMBERSHIP_ROWS]).then(resolve, reject),
        catch: (reject?: (reason: unknown) => unknown) =>
          Promise.resolve([...MEMBERSHIP_ROWS]).catch(reject),
      };
      return chain as never;
    });
    activeSpies.push(spy);
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    setCacheRedisClientForTesting(null);
  });

  it("cache-aside bypass: 5 consecutive reads hit SQL exactly once; invalidation forces a second read", async () => {
    expect(await getUserMemberships(USER_ID)).toEqual(MEMBERSHIP_ROWS);
    expect(await getUserMemberships(USER_ID)).toEqual(MEMBERSHIP_ROWS);
    expect(await getUserMemberships(USER_ID)).toEqual(MEMBERSHIP_ROWS);
    expect(await getUserMemberships(USER_ID)).toEqual(MEMBERSHIP_ROWS);
    expect(await getUserMemberships(USER_ID)).toEqual(MEMBERSHIP_ROWS);
    expect(selectCalls).toBe(1);

    await invalidateUserMembershipsCache(USER_ID);
    expect(await getUserMemberships(USER_ID)).toEqual(MEMBERSHIP_ROWS);
    expect(selectCalls).toBe(2);

    // Repopulated cache serves further reads without SQL
    await getUserMemberships(USER_ID);
    expect(selectCalls).toBe(2);
  });

  it("stores the payload under user:{userId}:memberships", async () => {
    await getUserMemberships(USER_ID);
    expect(fakeRedis.store.has(`user:${USER_ID}:memberships`)).toBe(true);
  });

  it("caches an empty membership list without re-querying on every call", async () => {
    const spy = spyOn(db, "select").mockImplementation(() => {
      selectCalls++;
      const chain = {
        from: () => chain,
        where: () => chain,
        limit: () => chain,
        then: (resolve?: (value: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
        catch: () => undefined as never,
      };
      return chain as never;
    });
    activeSpies.push(spy);

    await getUserMemberships(USER_ID);
    await getUserMemberships(USER_ID);
    expect(selectCalls).toBe(1);
    expect(await getUserMemberships(USER_ID)).toEqual([]);
  });

  it("fails open to SQL when Redis is down (no stale data served during outage)", async () => {
    setCacheRedisClientForTesting(makeFakeRedis({ outage: true }));

    const memberships = await getUserMemberships(USER_ID);
    expect(memberships).toEqual(MEMBERSHIP_ROWS);
    expect(selectCalls).toBe(1); // every read bypasses the broken cache
  });

  it("ignores a corrupted cache payload and re-reads from SQL instead of trusting it", async () => {
    fakeRedis.store.set(
      `user:${USER_ID}:memberships`,
      JSON.stringify([{ orgId: "not-a-uuid", role: "superadmin" }])
    );

    const memberships = await getUserMemberships(USER_ID);
    expect(memberships).toEqual(MEMBERSHIP_ROWS);
    expect(selectCalls).toBe(1);
  });

  it("reads the current role on each lookup even when the membership list is cached", async () => {
    fakeRedis.store.set(
      `user:${USER_ID}:memberships`,
      JSON.stringify([{ orgId: ORG_A, role: "viewer" }])
    );

    expect(await getUserOrgRole(USER_ID, ORG_A)).toBe("owner");
    expect(await getUserOrgRole(USER_ID, ORG_A)).toBe("owner");
    expect(selectCalls).toBe(2);
  });

  it("getUserOrgRole returns null for malformed ids without touching cache or DB", async () => {
    expect(await getUserOrgRole("garbage", ORG_A)).toBeNull();
    expect(selectCalls).toBe(0);
    expect(fakeRedis.store.size).toBe(0);
  });

  it("returns null for an org the user does not belong to", async () => {
    const OTHER_ORG = "33333333-3333-3333-3333-333333333333";
    expect(await getUserOrgRole(USER_ID, OTHER_ORG)).toBeNull();
  });
});
