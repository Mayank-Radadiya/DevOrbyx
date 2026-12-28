import { describe, expect, it, mock, spyOn, beforeEach, afterEach } from "bun:test";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { isFeatureEnabled, setFeatureFlag, resetFeatureFlagCache } from "../src/lib/features";
import { POST as postToggle } from "../src/app/api/internal/features/toggle/route";
import { db, featureFlags, orgFeatureOverrides, users } from "@/db";

const getSession = mock(async (): Promise<{ user: { id: string } } | null> => null);
mock.module("next/headers", () => ({ headers: async () => new Headers() }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession } } }));
mock.module("@/lib/pat", () => ({ verifyPersonalAccessToken: mock() }));

type MockDbClient = {
  select: (fields?: unknown) => unknown;
  insert: (table?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbClient;

const ORG_A = "11111111-1111-1111-1111-111111111111";
const ORG_B = "22222222-2222-2222-2222-222222222222";

/**
 * Drizzle-style thenable chain. `from(table)` routes to per-table row sets so
 * multi-query flows (override lookup -> global fallback) resolve correctly.
 */
function routedChain(
  routes: Array<{ table: unknown; rows: unknown[] }>,
  capture?: { values?: Record<string, unknown>; conflict?: Record<string, unknown> }
): Record<string, unknown> {
  const makeChain = (rows: unknown[]): Record<string, unknown> => {
    const chain: Record<string, unknown> = {
      where: () => chain,
      limit: () => chain,
      values: (vals: Record<string, unknown>) => {
        if (capture) capture.values = vals;
        return chain;
      },
      onConflictDoUpdate: (arg: Record<string, unknown>) => {
        if (capture) capture.conflict = arg;
        return chain;
      },
      then: (resolve?: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
      catch: (reject?: (reason: unknown) => unknown) => Promise.resolve(rows).catch(reject),
    };
    return chain;
  };
  const root: Record<string, unknown> = {
    from: (table: unknown) => {
      const route = routes.find((r) => r.table === table);
      return makeChain(route ? route.rows : []);
    },
    values: (vals: Record<string, unknown>) => {
      if (capture) capture.values = vals;
      return makeChain([]);
    },
  };
  return root;
}

type NextRequestInit = ConstructorParameters<typeof NextRequest>[1];

function internalRequest(init?: NextRequestInit): NextRequest {
  return new NextRequest("http://localhost:3000/api/internal/features/toggle", init);
}

describe("Task 92: Feature Preview flags", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];
  const savedSecret = process.env.INTERNAL_API_SECRET;
  const serviceCredential = randomUUID();

  beforeEach(() => {
    getSession.mockClear();
    getSession.mockResolvedValue(null);
    resetFeatureFlagCache();
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    if (savedSecret === undefined) delete process.env.INTERNAL_API_SECRET;
    else process.env.INTERNAL_API_SECRET = savedSecret;
    resetFeatureFlagCache();
  });

  describe("isFeatureEnabled resolution", () => {
    it("org override wins over global: Org A enabled, Org B falls back", async () => {
      // Global new_ui=false; ORG_A has an override (true), ORG_B does not.
      let overrideRows: unknown[] = [{ isEnabled: true }];
      const spy = spyOn(dbMock, "select").mockImplementation(() => {
        const routes = [
          { table: orgFeatureOverrides, rows: overrideRows },
          { table: featureFlags, rows: [{ isEnabled: false }] },
        ];
        return routedChain(routes) as never;
      });
      activeSpies.push(spy);

      const orgAResult = await isFeatureEnabled("new_ui", ORG_A);
      expect(orgAResult).toBe(true);

      overrideRows = []; // ORG_B has no override
      const orgBResult = await isFeatureEnabled("new_ui", ORG_B);
      expect(orgBResult).toBe(false);
    });

    it("explicit false override beats a globally-enabled flag", async () => {
      const spy = spyOn(dbMock, "select").mockImplementation(
        () =>
          routedChain([
            { table: orgFeatureOverrides, rows: [{ isEnabled: false }] },
            { table: featureFlags, rows: [{ isEnabled: true }] },
          ]) as never
      );
      activeSpies.push(spy);

      const result = await isFeatureEnabled("new_ui", ORG_A);
      expect(result).toBe(false);
    });

    it("no orgId reads the global flag directly", async () => {
      const spy = spyOn(dbMock, "select").mockImplementation(
        () => routedChain([{ table: featureFlags, rows: [{ isEnabled: true }] }]) as never
      );
      activeSpies.push(spy);

      const result = await isFeatureEnabled("new_ui");
      expect(result).toBe(true);
    });

    it("unknown feature key resolves to false without throwing", async () => {
      const spy = spyOn(dbMock, "select").mockImplementation(
        () => routedChain([{ table: featureFlags, rows: [] }]) as never
      );
      activeSpies.push(spy);

      const result = await isFeatureEnabled("does_not_exist", ORG_A);
      expect(result).toBe(false);
    });

    it("fail-closed: database error resolves to false", async () => {
      const spy = spyOn(dbMock, "select").mockImplementation(() => {
        throw new Error("connection refused");
      });
      activeSpies.push(spy);

      const result = await isFeatureEnabled("new_ui", ORG_A);
      expect(result).toBe(false);
    });

    it("caches within the TTL window (single DB read until cache reset)", async () => {
      const spy = spyOn(dbMock, "select").mockImplementation(
        () => routedChain([{ table: featureFlags, rows: [{ isEnabled: true }] }]) as never
      );
      activeSpies.push(spy);

      await isFeatureEnabled("new_ui");
      await isFeatureEnabled("new_ui");
      expect(spy).toHaveBeenCalledTimes(1);

      resetFeatureFlagCache("new_ui");
      await isFeatureEnabled("new_ui");
      expect(spy).toHaveBeenCalledTimes(2);
    });
  });

  describe("setFeatureFlag upsert", () => {
    it("writes the boolean keyed by feature key and invalidates cache", async () => {
      getSession.mockResolvedValue({ user: { id: "platform-admin" } });
      const selectSpy = spyOn(dbMock, "select").mockImplementation(
        () => routedChain([{ table: users, rows: [{ isSuperAdmin: true }] }]) as never
      );
      const capture: { values?: Record<string, unknown>; conflict?: Record<string, unknown> } = {};
      const insertSpy = spyOn(dbMock, "insert").mockImplementation(
        () => routedChain([], capture) as never
      );
      activeSpies.push(selectSpy, insertSpy);

      await setFeatureFlag(" new_ui ", true);

      expect(capture.values?.key).toBe("new_ui");
      expect(capture.values?.isEnabled).toBe(true);
      expect((capture.conflict?.set as Record<string, unknown>).isEnabled).toBe(true);
    });
  });

  describe("POST /api/internal/features/toggle", () => {
    it.each([
      { reason: "missing credential", configured: serviceCredential, provided: undefined },
      { reason: "wrong credential", configured: serviceCredential, provided: randomUUID() },
      { reason: "missing configuration", configured: undefined, provided: serviceCredential },
      { reason: "blank configuration", configured: " ", provided: " " },
    ])("denies a $reason even with a super-admin session", async ({ configured, provided }) => {
      if (configured === undefined) delete process.env.INTERNAL_API_SECRET;
      else process.env.INTERNAL_API_SECRET = configured;
      getSession.mockResolvedValue({ user: { id: "platform-admin" } });
      const selectSpy = spyOn(dbMock, "select").mockImplementation(
        () => routedChain([{ table: users, rows: [{ isSuperAdmin: true }] }]) as never
      );
      const insertSpy = spyOn(dbMock, "insert").mockImplementation(() => routedChain([]));
      activeSpies.push(selectSpy, insertSpy);

      const headers = new Headers();
      if (provided !== undefined) headers.set("x-internal-secret", provided);
      const res = await postToggle(
        internalRequest({
          method: "POST",
          headers,
          body: JSON.stringify({ feature_key: "new_ui", is_enabled: true }),
        })
      );
      expect(res.status).toBe(401);
      expect(getSession).not.toHaveBeenCalled();
      expect(selectSpy).not.toHaveBeenCalled();
      expect(insertSpy).not.toHaveBeenCalled();
    });

    it.each([
      { label: "malformed JSON", body: "{" },
      { label: "blank flag key", body: JSON.stringify({ feature_key: " ", is_enabled: true }) },
      {
        label: "non-boolean flag value",
        body: JSON.stringify({ feature_key: "new_ui", is_enabled: "yes-please" }),
      },
      {
        label: "invalid org ID",
        body: JSON.stringify({ feature_key: "new_ui", is_enabled: true, org_id: "not-a-uuid" }),
      },
    ])("rejects $label before accessing flags", async ({ body }) => {
      process.env.INTERNAL_API_SECRET = serviceCredential;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => routedChain([]));
      const insertSpy = spyOn(dbMock, "insert").mockImplementation(() => routedChain([]));
      activeSpies.push(selectSpy, insertSpy);

      const res = await postToggle(
        internalRequest({
          method: "POST",
          headers: { "x-internal-secret": serviceCredential },
          body,
        })
      );
      expect(res.status).toBe(400);
      expect(selectSpy).not.toHaveBeenCalled();
      expect(insertSpy).not.toHaveBeenCalled();
    });

    it("returns 404 when toggling an unknown flag for an org", async () => {
      process.env.INTERNAL_API_SECRET = serviceCredential;

      const spy = spyOn(dbMock, "select").mockImplementation(
        () => routedChain([{ table: featureFlags, rows: [] }]) as never
      );
      activeSpies.push(spy);

      const res = await postToggle(
        internalRequest({
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-internal-secret": serviceCredential,
          },
          body: JSON.stringify({ feature_key: "ghost_flag", is_enabled: true, org_id: ORG_A }),
        })
      );
      expect(res.status).toBe(404);
    });

    it("toggles an org override via upsert and responds ok", async () => {
      process.env.INTERNAL_API_SECRET = serviceCredential;

      const capture: { values?: Record<string, unknown>; conflict?: Record<string, unknown> } = {};
      const selectSpy = spyOn(dbMock, "select").mockImplementation(
        () => routedChain([{ table: featureFlags, rows: [{ key: "new_ui" }] }]) as never
      );
      const insertSpy = spyOn(dbMock, "insert").mockImplementation(
        () => routedChain([], capture) as never
      );
      activeSpies.push(selectSpy, insertSpy);

      const res = await postToggle(
        internalRequest({
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-internal-secret": serviceCredential,
          },
          body: JSON.stringify({ feature_key: "new_ui", is_enabled: true, org_id: ORG_A }),
        })
      );

      expect(res.status).toBe(200);
      expect(getSession).not.toHaveBeenCalled();
      const data = await res.json();
      expect(data.ok).toBe(true);
      expect(capture.values?.featureKey).toBe("new_ui");
      expect(capture.values?.orgId).toBe(ORG_A);
      expect(capture.values?.isEnabled).toBe(true);
    });

    it.each([undefined, null])("upserts a global flag with org_id %s", async (orgId) => {
      process.env.INTERNAL_API_SECRET = serviceCredential;

      const capture: { values?: Record<string, unknown>; conflict?: Record<string, unknown> } = {};
      const insertSpy = spyOn(dbMock, "insert").mockImplementation(
        () => routedChain([], capture) as never
      );
      activeSpies.push(insertSpy);

      const res = await postToggle(
        internalRequest({
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-internal-secret": serviceCredential,
          },
          body: JSON.stringify({ feature_key: "new_ui", is_enabled: false, org_id: orgId }),
        })
      );

      expect(res.status).toBe(200);
      expect(getSession).not.toHaveBeenCalled();
      expect(capture.values?.key).toBe("new_ui");
      expect(capture.values?.isEnabled).toBe(false);
    });
  });

  it("schema exports both feature tables", () => {
    expect(featureFlags).toBeDefined();
    expect(orgFeatureOverrides).toBeDefined();
  });
});
