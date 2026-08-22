import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest, NextResponse } from "next/server";
import { proxy } from "../src/proxy";
import {
  getMaintenanceMode,
  setMaintenanceMode,
  resetMaintenanceModeCache,
  MAINTENANCE_MODE_KEY,
} from "../src/lib/maintenance";
import { GET as getStatus, POST as postStatus } from "../src/app/api/internal/status/route";
import { db, appSettings } from "@/db";

type MockDbClient = {
  select: (fields?: unknown) => unknown;
  insert: (table?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbClient;

/**
 * Builds a thenable Drizzle-style chain supporting the query paths used by the
 * maintenance flag helpers:
 * - select().from().where() -> resolves `rows`
 * - insert().values().onConflictDoUpdate() -> resolves `returned`
 * Captures written args so tests can assert what would be persisted.
 */
type DbChain = {
  from: (t?: unknown) => DbChain;
  where: (c?: unknown) => DbChain;
  limit: (n: number) => DbChain;
  values: (v: Record<string, unknown>) => DbChain;
  onConflictDoUpdate: (a: Record<string, unknown>) => DbChain;
};

function buildDbChain(
  rows: unknown[],
  capture?: { values?: Record<string, unknown>; conflict?: Record<string, unknown> }
): DbChain & Promise<unknown[]> {
  const promise = Promise.resolve(rows);
  const chain: Record<string, unknown> = {};
  chain.from = () => promise;
  chain.where = () => promise;
  chain.limit = () => promise;
  chain.values = (vals: Record<string, unknown>) => {
    if (capture) capture.values = vals;
    return promise;
  };
  chain.onConflictDoUpdate = (arg: Record<string, unknown>) => {
    if (capture) capture.conflict = arg;
    return promise;
  };
  return Object.assign(promise, chain) as unknown as DbChain & Promise<unknown[]>;
}

function makeRequest(path: string): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`);
}

function isRedirectTo(response: NextResponse | undefined, path: string): boolean {
  return (
    response !== undefined &&
    [307, 302, 308].includes(response.status) &&
    response.headers.get("location") === `http://localhost:3000${path}`
  );
}

describe("Task 90: Maintenance mode & system status", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    savedEnv.MAINTENANCE_MODE = process.env.MAINTENANCE_MODE;
    savedEnv.INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET;
    delete process.env.MAINTENANCE_MODE;
    resetMaintenanceModeCache();
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetMaintenanceModeCache();
  });

  describe("getMaintenanceMode", () => {
    it("returns true when the app_settings flag row is true", async () => {
      const dbSpy = spyOn(dbMock, "select").mockReturnValue(
        buildDbChain([{ key: MAINTENANCE_MODE_KEY, value: true }]) as never
      );
      activeSpies.push(dbSpy);

      const result = await getMaintenanceMode({ maxAgeMs: 0 });
      expect(result).toBe(true);
    });

    it("returns false when the flag row exists but is false", async () => {
      const dbSpy = spyOn(dbMock, "select").mockReturnValue(
        buildDbChain([{ key: MAINTENANCE_MODE_KEY, value: false }]) as never
      );
      activeSpies.push(dbSpy);

      const result = await getMaintenanceMode({ maxAgeMs: 0 });
      expect(result).toBe(false);
    });

    it("returns false when no flag row exists yet", async () => {
      const dbSpy = spyOn(dbMock, "select").mockReturnValue(buildDbChain([]) as never);
      activeSpies.push(dbSpy);

      const result = await getMaintenanceMode({ maxAgeMs: 0 });
      expect(result).toBe(false);
    });

    it("fail-open: returns false when the database lookup throws", async () => {
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        throw new Error("connection refused");
      });
      activeSpies.push(dbSpy);

      const result = await getMaintenanceMode({ maxAgeMs: 0 });
      expect(result).toBe(false);
    });

    it("honors an explicit MAINTENANCE_MODE=true env override without touching the database", async () => {
      process.env.MAINTENANCE_MODE = "true";
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        throw new Error("should not be called");
      });
      activeSpies.push(dbSpy);

      const result = await getMaintenanceMode({ maxAgeMs: 0 });
      expect(result).toBe(true);
    });

    it("caches the flag within the TTL window (single DB read)", async () => {
      const dbSpy = spyOn(dbMock, "select").mockReturnValue(
        buildDbChain([{ key: MAINTENANCE_MODE_KEY, value: true }]) as never
      );
      activeSpies.push(dbSpy);

      await getMaintenanceMode();
      await getMaintenanceMode();
      expect(dbSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("setMaintenanceMode upsert", () => {
    it("writes the boolean flag keyed by maintenance_mode", async () => {
      const capture: { values?: Record<string, unknown>; conflict?: Record<string, unknown> } = {};
      const dbSpy = spyOn(dbMock, "insert").mockImplementation(() => {
        return buildDbChain([], capture) as never;
      });
      activeSpies.push(dbSpy);

      await setMaintenanceMode(true);

      expect(capture.values?.key).toBe(MAINTENANCE_MODE_KEY);
      expect(capture.values?.value).toBe(true);
      expect((capture.conflict?.set as Record<string, unknown>).value).toBe(true);
    });
  });

  describe("proxy maintenance interceptor", () => {
    function mockDbFlag(enabled: boolean | Error) {
      const spy = spyOn(dbMock, "select").mockImplementation(() => {
        if (enabled instanceof Error) throw enabled;
        return buildDbChain(enabled ? [{ key: MAINTENANCE_MODE_KEY, value: true }] : []) as never;
      });
      activeSpies.push(spy);
      return spy;
    }

    it("redirects /dashboard to /status with 307 while maintenance mode is on", async () => {
      mockDbFlag(true);

      const res = await proxy(makeRequest("/dashboard"));
      expect(isRedirectTo(res, "/status")).toBe(true);
      expect(res?.status).toBe(307);
    });

    it("keeps /status accessible while maintenance mode is on (no redirect loop)", async () => {
      mockDbFlag(true);

      const res = await proxy(makeRequest("/status"));
      expect(isRedirectTo(res, "/status")).toBe(false);
    });

    it("exempts /api/* routes while maintenance mode is on", async () => {
      mockDbFlag(true);

      const res = await proxy(makeRequest("/api/chat"));
      expect(isRedirectTo(res, "/status")).toBe(false);
    });

    it("fail-open: serves normal traffic when the flag lookup errors", async () => {
      mockDbFlag(new Error("redis down"));

      const res = await proxy(makeRequest("/pricing"));
      expect(isRedirectTo(res, "/status")).toBe(false);
    });

    it("serves normal traffic once maintenance mode is disabled", async () => {
      mockDbFlag(false);

      const res = await proxy(makeRequest("/pricing"));
      expect(isRedirectTo(res, "/status")).toBe(false);
    });
  });

  describe("POST /api/internal/status", () => {
    function internalRequest(
      path: string,
      init?: ConstructorParameters<typeof NextRequest>[1]
    ): NextRequest {
      return new NextRequest(`http://localhost:3000${path}`, init);
    }

    it("is fully disabled (404) when INTERNAL_API_SECRET is unset", async () => {
      delete process.env.INTERNAL_API_SECRET;

      const req = internalRequest("/api/internal/status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ maintenance_mode: true }),
      });
      const res = await postStatus(req);
      expect(res.status).toBe(404);
    });

    it("rejects requests without a valid X-Internal-Secret header (401)", async () => {
      process.env.INTERNAL_API_SECRET = "test_secret_value_at_least_long_enough";

      const req = internalRequest("/api/internal/status", {
        method: "POST",
        headers: { "content-type": "application/json" },
      });
      const res = await postStatus(req);
      expect(res.status).toBe(401);
    });

    it("toggles maintenance mode on and responds with the new state", async () => {
      process.env.INTERNAL_API_SECRET = "test_secret_value_at_least_long_enough";

      const capture: { values?: Record<string, unknown>; conflict?: Record<string, unknown> } = {};
      const insertSpy = spyOn(dbMock, "insert").mockImplementation(() => {
        return buildDbChain([], capture) as never;
      });
      activeSpies.push(insertSpy);

      const req = internalRequest("/api/internal/status", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-internal-secret": "test_secret_value_at_least_long_enough",
        },
        body: JSON.stringify({ maintenance_mode: true }),
      });
      const res = await postStatus(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.maintenance_mode).toBe(true);
      expect(capture.values?.value).toBe(true);
    });

    it("rejects malformed payloads with 400", async () => {
      process.env.INTERNAL_API_SECRET = "test_secret_value_at_least_long_enough";

      const req = internalRequest("/api/internal/status", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-internal-secret": "test_secret_value_at_least_long_enough",
        },
        body: JSON.stringify({ maintenance_mode: "definitely-not-a-boolean" }),
      });
      const res = await postStatus(req);
      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/internal/status", () => {
    it("reports the current maintenance flag for authorized callers", async () => {
      process.env.INTERNAL_API_SECRET = "test_secret_value_at_least_long_enough";

      const selectSpy = spyOn(dbMock, "select").mockReturnValue(
        buildDbChain([{ key: MAINTENANCE_MODE_KEY, value: true }]) as never
      );
      activeSpies.push(selectSpy);

      const req = new NextRequest("http://localhost:3000/api/internal/status", {
        headers: { "x-internal-secret": "test_secret_value_at_least_long_enough" },
      });
      const res = await getStatus(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.maintenance_mode).toBe(true);
    });
  });

  it("app_settings table is exported from the shared schema", () => {
    expect(appSettings).toBeDefined();
  });
});
