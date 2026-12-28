import { describe, expect, it, beforeEach, afterEach, mock, spyOn } from "bun:test";
import { db, featureFlags, orgFeatureOverrides, users } from "../src/db";
import {
  isFeatureEnabled,
  resetFeatureFlagCache,
  setFeatureFlag,
  setOrgFeatureOverride,
} from "../src/lib/features";
import { setCacheRedisClientForTesting, type CacheRedisClient } from "../src/lib/redis-cache";

const getSession = mock(async (): Promise<{ user: { id: string } } | null> => null);
mock.module("next/headers", () => ({ headers: async () => new Headers() }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession } } }));
mock.module("@/lib/pat", () => ({ verifyPersonalAccessToken: mock() }));

const ORG_A = "11111111-1111-1111-1111-111111111111";

function makeFakeRedis(opts: { outage?: boolean } = {}): CacheRedisClient & {
  store: Map<string, string>;
  commands: string[];
} {
  const store = new Map<string, string>();
  const commands: string[] = [];
  const fail = () => {
    if (opts.outage) throw new Error("Connection timeout");
  };
  return {
    store,
    commands,
    async get(key) {
      fail();
      return store.get(key) ?? null;
    },
    async set(key, value) {
      commands.push("SET");
      fail();
      store.set(key, value);
      return "OK";
    },
    async del(...keys) {
      commands.push("DEL");
      fail();
      let removed = 0;
      for (const key of keys) {
        if (store.delete(key)) removed++;
      }
      return removed;
    },
    async scan(cursor, ...args) {
      commands.push("SCAN");
      fail();
      const matchIdx = args.indexOf("MATCH");
      const pattern = matchIdx >= 0 ? String(args[matchIdx + 1]) : "*";
      const regex = new RegExp(`^${pattern.replace(/\*/g, ".*")}$`);
      return ["0", [...store.keys()].filter((k) => regex.test(k))] as [string, string[]];
    },
  };
}

/**
 * Drizzle-style thenable; `from(table)` routes to per-table row sets so
 * multi-query flows resolve correctly (same pattern as features.test.ts).
 */
function routedChain(routes: Array<{ table: unknown; rows: unknown[] }>): Record<string, unknown> {
  const makeChain = (rows: unknown[]): Record<string, unknown> => {
    const c: Record<string, unknown> = {
      where: () => c,
      limit: () => c,
      values: () => c,
      onConflictDoUpdate: () => Promise.resolve(),
      then: (resolve?: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
      catch: (reject?: (reason: unknown) => unknown) => Promise.resolve(rows).catch(reject),
    };
    return c;
  };
  return {
    from: (table: unknown) => {
      const route = routes.find((r) => r.table === table);
      return makeChain(route ? route.rows : []);
    },
    values: () => makeChain([]),
  };
}

describe("Task 106: feature flag Redis snapshot layer", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];
  const fakeRedis = makeFakeRedis();

  beforeEach(() => {
    getSession.mockResolvedValue(null);
    fakeRedis.store.clear();
    fakeRedis.commands.length = 0;
    setCacheRedisClientForTesting(fakeRedis);
    resetFeatureFlagCache();
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    setCacheRedisClientForTesting(null);
    resetFeatureFlagCache();
  });

  it("serves repeat reads from the shared Redis snapshot even after the memory cache resets", async () => {
    const overrideRows: unknown[] = [];
    let globalRows = [{ isEnabled: true }];
    const spy = spyOn(db, "select").mockImplementation(() => {
      const routes = [
        { table: orgFeatureOverrides, rows: overrideRows },
        { table: featureFlags, rows: globalRows },
      ];
      return routedChain(routes) as never;
    });
    activeSpies.push(spy);

    expect(await isFeatureEnabled("new_ui")).toBe(true);

    // Flip the SQL answer and clear ONLY the process-local layer: Redis L2
    // must keep serving the previously resolved value until invalidated.
    globalRows = [{ isEnabled: false }];
    resetFeatureFlagCache();

    expect(await isFeatureEnabled("new_ui")).toBe(true);
  });

  it("stores snapshots under org:{orgId|global}:features keys", async () => {
    const spy = spyOn(db, "select").mockImplementation(
      () =>
        routedChain([
          { table: orgFeatureOverrides, rows: [] },
          { table: featureFlags, rows: [{ isEnabled: true }] },
        ]) as never
    );
    activeSpies.push(spy);

    await isFeatureEnabled("new_ui");
    await isFeatureEnabled("new_ui", ORG_A);

    expect(fakeRedis.store.has("org:global:features")).toBe(true);
    expect(fakeRedis.store.has(`org:${ORG_A}:features`)).toBe(true);
  });

  it("ignores corrupted snapshot payloads and re-reads SQL", async () => {
    fakeRedis.store.set("org:global:features", JSON.stringify("garbage"));
    const spy = spyOn(db, "select").mockImplementation(
      () => routedChain([{ table: featureFlags, rows: [{ isEnabled: true }] }]) as never
    );
    activeSpies.push(spy);

    expect(await isFeatureEnabled("new_ui")).toBe(true);
  });

  it("fails open to direct SQL reads when Redis is down", async () => {
    setCacheRedisClientForTesting(makeFakeRedis({ outage: true }));
    const spy = spyOn(db, "select").mockImplementation(
      () =>
        routedChain([
          { table: orgFeatureOverrides, rows: [] },
          { table: featureFlags, rows: [{ isEnabled: true }] },
        ]) as never
    );
    activeSpies.push(spy);

    expect(await isFeatureEnabled("new_ui")).toBe(true);
    expect(await isFeatureEnabled("new_ui", ORG_A)).toBe(true);
  });

  describe("direct flag mutations", () => {
    const enableGlobal = () => setFeatureFlag("new_ui", true);
    const enableOverride = () => setOrgFeatureOverride("new_ui", ORG_A, true);

    it.each([
      { actor: "a signed-out caller", session: null },
      { actor: "an org owner", session: { user: { id: "other-org-owner" } } },
    ])("denies $actor at both setters without touching storage", async ({ session }) => {
      getSession.mockResolvedValue(session);
      const select = spyOn(db, "select").mockImplementation(
        () => routedChain([{ table: users, rows: [{ isSuperAdmin: false }] }]) as never
      );
      const insert = spyOn(db, "insert").mockImplementation(() => routedChain([]) as never);
      activeSpies.push(select, insert);

      const results = [await enableGlobal(), await enableOverride()];

      expect(insert).not.toHaveBeenCalled();
      expect(fakeRedis.commands).toEqual([]);
      expect(results).toEqual([{ ok: false }, { ok: false }]);
    });

    it.each([
      { field: "a blank global key", run: () => setFeatureFlag("  ", true) },
      {
        field: "an overlong org key",
        run: () => setOrgFeatureOverride("k".repeat(65), ORG_A, true),
      },
      {
        field: "an invalid org ID",
        run: () => setOrgFeatureOverride("new_ui", "not-a-uuid", true),
      },
      {
        field: "a non-boolean global value",
        run: () => setFeatureFlag("new_ui", "true" as unknown as boolean),
      },
      {
        field: "a non-boolean org value",
        run: () => setOrgFeatureOverride("new_ui", ORG_A, 1 as unknown as boolean),
      },
    ])("rejects $field without touching storage", async ({ run }) => {
      getSession.mockResolvedValue({ user: { id: "platform-admin" } });
      const select = spyOn(db, "select").mockImplementation(
        () => routedChain([{ table: users, rows: [{ isSuperAdmin: true }] }]) as never
      );
      const insert = spyOn(db, "insert").mockImplementation(() => routedChain([]) as never);
      activeSpies.push(select, insert);

      const result = await run();

      expect(insert).not.toHaveBeenCalled();
      expect(fakeRedis.commands).toEqual([]);
      expect(result).toEqual({ ok: false });
    });
  });

  it("setOrgFeatureOverride invalidates that org's snapshot", async () => {
    getSession.mockResolvedValue({ user: { id: "platform-admin" } });
    const selectSpy = spyOn(db, "select").mockImplementation(
      () =>
        routedChain([
          { table: users, rows: [{ isSuperAdmin: true }] },
          { table: orgFeatureOverrides, rows: [] },
          { table: featureFlags, rows: [{ isEnabled: true }] },
        ]) as never
    );
    const insertSpy = spyOn(db, "insert").mockImplementation(() => routedChain([]) as never);
    activeSpies.push(selectSpy, insertSpy);

    await isFeatureEnabled("new_ui", ORG_A);
    expect(fakeRedis.store.has(`org:${ORG_A}:features`)).toBe(true);

    expect(await setOrgFeatureOverride("new_ui", ORG_A, false)).toEqual({ ok: true });

    expect(insertSpy).toHaveBeenCalledWith(orgFeatureOverrides);
    expect(fakeRedis.store.has(`org:${ORG_A}:features`)).toBe(false);
  });

  it("setFeatureFlag sweeps every org snapshot (global flips affect all orgs)", async () => {
    getSession.mockResolvedValue({ user: { id: "platform-admin" } });
    const selectSpy = spyOn(db, "select").mockImplementation(
      () =>
        routedChain([
          { table: users, rows: [{ isSuperAdmin: true }] },
          { table: orgFeatureOverrides, rows: [] },
          { table: featureFlags, rows: [{ isEnabled: true }] },
        ]) as never
    );
    const insertSpy = spyOn(db, "insert").mockImplementation(() => routedChain([]) as never);
    activeSpies.push(selectSpy, insertSpy);

    await isFeatureEnabled("new_ui", ORG_A);
    await isFeatureEnabled("new_ui");
    expect(Object.keys(fakeRedis.store).length >= 2 || fakeRedis.store.size >= 2).toBe(true);

    expect(await setFeatureFlag("new_ui", false)).toEqual({ ok: true });

    expect(insertSpy).toHaveBeenCalledWith(featureFlags);
    expect([...fakeRedis.store.keys()].filter((k) => k.startsWith("org:"))).toEqual([]);
  });
});
