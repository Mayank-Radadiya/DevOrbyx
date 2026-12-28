import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";

// Provide dummy Stripe keys for tests
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_stripe_webhook_tests";
process.env.STRIPE_WEBHOOK_SECRET =
  process.env.STRIPE_WEBHOOK_SECRET || "whsec_stripe_webhook_tests";

import { GET as orgMetricsGet } from "../src/app/api/orgs/[orgId]/metrics/route";
import { auth } from "../src/lib/auth";
import { db, readDb } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => MockDbChain;
  groupBy: (group?: unknown) => MockDbChain;
  orderBy: (order?: unknown) => Promise<unknown[]>;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;
const readDbMock = readDb as unknown as MockDbClient;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b2222222-2222-2222-2222-222222222222";

const mockAuthUser = {
  id: testUserId,
  email: "exec@devorbit.com",
  name: "Executive User",
  avatarUrl: "https://github.com/exec.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_metrics_test_123",
  userId: testUserId,
  token: "valid_metrics_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "OrgMetrics-Tester/1.0",
};

let activeSpies: Array<{ mockRestore: () => void }> = [];

function stubRoleAndMetricsQueries(opts: {
  role?: string | null;
  membershipOrgId?: string;
  rows?: unknown[];
}) {
  let selectCallCount = 0;
  const selectImpl = (): MockDbChain => {
    selectCallCount++;
    if (selectCallCount === 1) {
      // Role lookup in org_memberships
      return {
        from: () => ({
          where: () => ({
            limit: async () =>
              opts.role ? [{ orgId: opts.membershipOrgId ?? testOrgId, role: opts.role }] : [],
          }),
        }),
      } as unknown as MockDbChain;
    }

    if (selectCallCount === 2) {
      // Aggregated metrics time-series query
      const rows = opts.rows ?? [];
      return {
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              groupBy: () => ({
                orderBy: async () => rows,
              }),
            }),
          }),
        }),
      } as unknown as MockDbChain;
    }

    // 3. runStats query
    return {
      from: () => ({
        innerJoin: () => ({
          where: async () => [{ totalRuns: 0, prsOpened: 0, spendThisMonth: "0" }],
        }),
      }),
    } as unknown as MockDbChain;
  };
  const dbSpy = spyOn(dbMock, "select").mockImplementation(selectImpl);
  const readDbSpy = spyOn(readDbMock, "select").mockImplementation(selectImpl);
  activeSpies.push(dbSpy, readDbSpy);
}

describe("Task 104: Org-Wide Rollup API (/api/orgs/[orgId]/metrics)", () => {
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
      stubRoleAndMetricsQueries({
        role: "owner",
        membershipOrgId: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics`);
      const response = await orgMetricsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(response.status).toBe(403);
    });

    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(null as never));

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics`, {
        method: "GET",
      });

      const res = await orgMetricsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.error).toContain("Unauthorized");
    });

    it("returns 403 Forbidden if user is a standard viewer", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      stubRoleAndMetricsQueries({ role: "viewer" });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics`, {
        method: "GET",
      });

      const res = await orgMetricsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.error).toContain("Insufficient permissions");
    });

    it("returns 403 Forbidden if user is a contributor", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      stubRoleAndMetricsQueries({ role: "contributor" });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics`, {
        method: "GET",
      });

      const res = await orgMetricsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(403);
    });

    it("allows access for maintainers and owners", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      stubRoleAndMetricsQueries({
        role: "maintainer",
        rows: [],
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics`, {
        method: "GET",
      });

      const res = await orgMetricsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
    });
  });

  describe("Weighted Average SQL and Rollup Math Calculation", () => {
    it("accurately calculates weighted AI approval rate (~88.24%) across repositories rather than an unweighted average (45%)", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      // Simulation:
      // Repo A has 100 total PRs with 90 approved (90% approval rate).
      // Repo B has 2 total PRs with 0 approved (0% approval rate).
      // Aggregated for that date: totalPrReviews = 102, approvedPrs = 90.
      const simulatedDailyRow = {
        date: new Date("2026-08-20T00:00:00Z"),
        totalPrReviews: 102,
        approvedPrs: 90,
        totalGuardrailViolations: 8,
        criticalViolations: 1,
      };

      stubRoleAndMetricsQueries({
        role: "owner",
        rows: [simulatedDailyRow],
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics?days=30`, {
        method: "GET",
      });

      const res = await orgMetricsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body.timeSeries).toBeDefined();
      expect(body.timeSeries.length).toBe(1);

      const dayPoint = body.timeSeries[0];
      expect(dayPoint.totalPrReviews).toBe(102);
      expect(dayPoint.approvedPrs).toBe(90);
      expect(dayPoint.totalGuardrailViolations).toBe(8);
      expect(dayPoint.criticalViolations).toBe(1);

      // Weighted calculation: (90 / 102) * 100 = 88.24%
      // NOT 45% (which is the incorrect unweighted (90% + 0%) / 2)
      expect(dayPoint.aiApprovalRate).toBeCloseTo(88.24, 1);
      expect(dayPoint.aiApprovalRate).not.toBe(45);

      // Verify summary overall metrics
      expect(body.summary.totalPrReviews).toBe(102);
      expect(body.summary.approvedPrs).toBe(90);
      expect(body.summary.overallAiApprovalRate).toBeCloseTo(88.24, 1);
      expect(body.summary.totalGuardrailViolations).toBe(8);
      expect(body.summary.criticalViolations).toBe(1);
    });

    it("handles zero PR reviews without division-by-zero errors", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      const zeroPrRow = {
        date: new Date("2026-08-21T00:00:00Z"),
        totalPrReviews: 0,
        approvedPrs: 0,
        totalGuardrailViolations: 2,
        criticalViolations: 0,
      };

      stubRoleAndMetricsQueries({
        role: "owner",
        rows: [zeroPrRow],
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics`, {
        method: "GET",
      });

      const res = await orgMetricsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body.timeSeries[0].aiApprovalRate).toBe(0);
      expect(body.summary.overallAiApprovalRate).toBe(0);
    });
  });

  describe("Query Parameter Validation", () => {
    it("returns 400 when days is less than 1 or not a valid number", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      stubRoleAndMetricsQueries({ role: "owner" });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics?days=0`, {
        method: "GET",
      });

      const res = await orgMetricsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("Invalid query parameters");
    });
  });
});
