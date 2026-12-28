import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";

// Provide fake keys so the lazy Stripe singleton can initialize in unit tests
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_stripe_webhook_tests";
process.env.STRIPE_WEBHOOK_SECRET =
  process.env.STRIPE_WEBHOOK_SECRET || "whsec_stripe_webhook_tests";

import { GET as getRepoMetrics } from "../src/app/api/orgs/[orgId]/repos/[repoId]/metrics/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const pgDialect = new PgDialect();

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  where: (condition?: unknown) => Promise<unknown[]> & MockDbChain;
  orderBy: (order?: unknown) => Promise<unknown[]>;
  limit: (n: number) => Promise<unknown[]>;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "c1111111-1111-1111-1111-111111111111";
const testOrgId = "c2222222-2222-2222-2222-222222222222";
const testRepoId = "d2222222-2222-2222-2222-222222222222";

const mockAuthUser = {
  id: testUserId,
  email: "analytics-viewer@devorbit.com",
  name: "viewer",
  avatarUrl: "https://github.com/viewer.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_repo_metrics_test_123",
  userId: testUserId,
  token: "valid_repo_metrics_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "RepoMetrics-Tester/1.0",
};

let activeSpies: Array<{ mockRestore: () => void }> = [];

function makeMetricRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "a4444444-4444-4444-4444-444444444401",
    repoId: testRepoId,
    date: new Date("2026-08-20T00:00:00Z"),
    totalPrReviews: 12,
    approvedPrs: 9,
    aiApprovalRate: "75.00",
    totalGuardrailViolations: 3,
    criticalViolations: 1,
    createdAt: new Date("2026-08-21T00:00:00Z"),
    updatedAt: new Date("2026-08-21T00:00:00Z"),
    ...overrides,
  };
}

/**
 * Select call order for this route:
 *   1. Live role lookup via getUserOrgRole -> [{ orgId, role }]
 *   2. Tenancy check on repos       -> [{ id }] or []
 *   3. repoMetrics range query      -> rows
 */
function stubSelectQueries(opts: {
  role?: string | null;
  membershipOrgId?: string;
  inferredOrgId?: string;
  repoExists?: boolean;
  rows?: unknown[];
  onWhere?: (condition: unknown) => void;
  onOrderBy?: (order: unknown) => void;
}) {
  let selectCallCount = opts.inferredOrgId ? -1 : 0;
  const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
    selectCallCount++;
    if (selectCallCount === 0) {
      return {
        from: () => ({
          where: () => ({ limit: async () => [{ orgId: opts.inferredOrgId }] }),
        }),
      } as unknown as MockDbChain;
    }

    if (selectCallCount === 1) {
      const memberships = opts.role
        ? [{ orgId: opts.membershipOrgId ?? testOrgId, role: opts.role }]
        : [];
      return {
        from: () => ({
          where: () => ({
            limit: async () => memberships,
          }),
        }),
      } as unknown as MockDbChain;
    }

    if (selectCallCount === 2) {
      // Tenancy check: repo exists within org
      return {
        from: () => ({
          where: () => ({
            limit: async () => (opts.repoExists ? [{ id: testRepoId }] : []),
          }),
        }),
      } as unknown as MockDbChain;
    }

    // Metrics range query
    const rows = opts.rows ?? [];
    return {
      from: () => ({
        where: (condition?: unknown) => {
          opts.onWhere?.(condition);
          return {
            orderBy: async (order?: unknown) => {
              opts.onOrderBy?.(order);
              return rows;
            },
          };
        },
      }),
    } as unknown as MockDbChain;
  });
  activeSpies.push(dbSpy);
}

describe("Task 102/104: Repo Metrics API (/api/orgs/[orgId]/repos/[repoId]/metrics)", () => {
  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("Authentication & RBAC Permissions", () => {
    it("returns 403 for an owner of a different organization", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );
      stubSelectQueries({
        role: "owner",
        membershipOrgId: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics`
      );
      const response = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(response.status).toBe(403);
    });

    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(null as never));

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics`,
        { method: "GET" }
      );

      const res = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.error).toContain("Unauthorized");
    });

    it("returns 403 Forbidden if user has no membership in organization", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );
      stubSelectQueries({ role: null });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics`,
        { method: "GET" }
      );

      const res = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(403);
    });
  });

  describe("Tenancy Isolation", () => {
    it("returns 403 for a malformed organization parameter before querying the database", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );
      const select = spyOn(dbMock, "select").mockImplementation(() => {
        throw new Error("Malformed organization parameters must not trigger a lookup");
      });
      activeSpies.push(select);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/invalid-org/repos/${testRepoId}/metrics`
      );
      const response = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: "invalid-org", repoId: testRepoId }),
      });

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: "Forbidden: Missing or invalid organization context",
      });
      expect(select).not.toHaveBeenCalled();
    });

    it("returns 400 when the route has no explicit organization parameter", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );
      stubSelectQueries({ inferredOrgId: testOrgId, role: "viewer", repoExists: true });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics`
      );
      const response = await getRepoMetrics(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Invalid organization ID format" });
    });

    it("returns 404 when repo is missing or belongs to another organization", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );
      stubSelectQueries({ role: "viewer", repoExists: false });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics`,
        { method: "GET" }
      );

      const res = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body.error).toContain("Repository not found");
    });

    it("returns 400 when repoId is not a valid UUID", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );
      stubSelectQueries({ role: "viewer" });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/not-a-uuid/metrics`,
        { method: "GET" }
      );

      const res = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: "not-a-uuid" }),
      });

      expect(res.status).toBe(400);
    });
  });

  describe("Happy Path", () => {
    it("returns 200 with metrics array in ascending date order for viewers", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      const row1 = makeMetricRow();
      const row2 = makeMetricRow({
        id: "a5555555-5555-5555-5555-555555555502",
        date: new Date("2026-08-21T00:00:00Z"),
        totalPrReviews: 8,
        approvedPrs: 6,
        aiApprovalRate: "75.00",
      });

      let seenOrderBy: unknown;
      stubSelectQueries({
        role: "viewer",
        repoExists: true,
        rows: [row1, row2],
        onOrderBy: (order) => {
          seenOrderBy = order;
        },
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics?days=14`,
        { method: "GET" }
      );

      const res = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(Array.isArray(body.metrics)).toBe(true);
      expect(body.metrics.length).toBe(2);
      // Ordering is enforced by the query itself (mock echoes fixture rows),
      // so assert the orderBy clause targets repoMetrics.date ascending.
      expect(pgDialect.sqlToQuery(seenOrderBy as SQL).sql).toBe('"repo_metrics"."date" asc');
      expect(body.metrics[0].totalPrReviews).toBe(12);
      expect(body.metrics[0].approvedPrs).toBe(9);
      // Drizzle numeric columns are returned as strings — lock that contract.
      expect(body.metrics[1].aiApprovalRate).toBe("75.00");
      expect(body.metrics[1].totalGuardrailViolations).toBe(3);
    });

    it("returns 200 with empty metrics array when no data exists in range", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );
      stubSelectQueries({ role: "viewer", repoExists: true, rows: [] });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics`,
        { method: "GET" }
      );

      const res = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.metrics).toEqual([]);
    });

    it("accepts days=365 at the upper boundary and defaults when days is absent", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );
      stubSelectQueries({ role: "viewer", repoExists: true, rows: [makeMetricRow()] });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics?days=365`,
        { method: "GET" }
      );

      const res = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.metrics.length).toBe(1);
    });

    it("absent days uses default 30 window (cutoff = today - 29 days, UTC day start)", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      let seenWhere: unknown;
      let seenOrderBy: unknown;
      stubSelectQueries({
        role: "viewer",
        repoExists: true,
        rows: [makeMetricRow()],
        onWhere: (condition) => {
          seenWhere = condition;
        },
        onOrderBy: (order) => {
          seenOrderBy = order;
        },
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics`,
        { method: "GET" }
      );

      const res = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(200);

      // Cutoff is bound as the last param of and(eq(repoId), gte(date, cutoff)).
      const expectedCutoff = new Date();
      expectedCutoff.setUTCHours(0, 0, 0, 0);
      expectedCutoff.setUTCDate(expectedCutoff.getUTCDate() - 29);

      const whereQuery = pgDialect.sqlToQuery(seenWhere as SQL);
      // Drizzle maps Date params via toISOString(); accept either form.
      const rawCutoff = whereQuery.params[whereQuery.params.length - 1] as string | Date;
      expect(new Date(rawCutoff instanceof Date ? rawCutoff : String(rawCutoff)).getTime()).toBe(
        expectedCutoff.getTime()
      );

      // Default window query must also order by date ascending.
      expect(pgDialect.sqlToQuery(seenOrderBy as SQL).sql).toBe('"repo_metrics"."date" asc');
    });
  });

  describe("Validation Errors", () => {
    it.each(["0", "-5", "366", "abc"])("returns 400 when days=%s is invalid", async (days) => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );
      stubSelectQueries({ role: "viewer" });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics?days=${days}`,
        { method: "GET" }
      );

      const res = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("Invalid query parameters");
    });
  });

  describe("Internal Errors", () => {
    it("returns 500 with fixed generic message and never leaks internal error text", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );
      const errSpy = spyOn(console, "error").mockImplementation(() => {});
      activeSpies.push(errSpy);

      // Memberships lookup + tenancy check succeed; metrics query blows up with raw driver text.
      let selectCallCount = 0;
      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          selectCallCount++;
          if (selectCallCount === 1) {
            // Chain-tolerant role lookup (see stubSelectQueries).
            const memberships = [{ orgId: testOrgId, role: "viewer" }];
            return {
              from: () => ({
                where: () => ({
                  then: (resolve: (value: unknown[]) => void) => resolve(memberships),
                  limit: async () => memberships,
                }),
              }),
            } as unknown as MockDbChain;
          }
          if (selectCallCount === 2) {
            return {
              from: () => ({
                where: () => ({ limit: async () => [{ id: testRepoId }] }),
              }),
            } as unknown as MockDbChain;
          }
          return {
            from: () => ({
              where: () => ({
                orderBy: async () => {
                  throw new Error('relation "repo_metrix" does not exist at character 99');
                },
              }),
            }),
          } as unknown as MockDbChain;
        })
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/metrics`,
        { method: "GET" }
      );

      const res = await getRepoMetrics(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.error).toBe("Failed to list repo metrics");
      expect(Object.keys(body)).toEqual(["error"]);
      expect(JSON.stringify(body)).not.toContain("does not exist");
      expect(JSON.stringify(body)).not.toContain("repo_metrix");
      expect(JSON.stringify(body)).not.toContain("character 99");
      // Error details go to server logs, not the response body.
      expect(errSpy).toHaveBeenCalled();
    });
  });
});
