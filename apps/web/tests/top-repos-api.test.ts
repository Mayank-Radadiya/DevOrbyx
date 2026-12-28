import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";

// Provide dummy Stripe keys for tests
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_stripe_webhook_tests";
process.env.STRIPE_WEBHOOK_SECRET =
  process.env.STRIPE_WEBHOOK_SECRET || "whsec_stripe_webhook_tests";

import { GET as topReposGet } from "../src/app/api/orgs/[orgId]/metrics/top-repos/route";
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
  groupBy: (...fields: unknown[]) => Promise<unknown[]>;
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
  id: "sess_top_repos_test_123",
  userId: testUserId,
  token: "valid_top_repos_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "TopRepos-Tester/1.0",
};

let activeSpies: Array<{ mockRestore: () => void }> = [];

function stubRoleAndTopReposQueries(opts: {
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

    // Top repos grouped query
    const rows = opts.rows ?? [];
    return {
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            groupBy: async () => rows,
          }),
        }),
      }),
    } as unknown as MockDbChain;
  };
  const dbSpy = spyOn(dbMock, "select").mockImplementation(selectImpl);
  const readDbSpy = spyOn(readDbMock, "select").mockImplementation(selectImpl);
  activeSpies.push(dbSpy, readDbSpy);
}

describe("Task 104: Top Repositories API (/api/orgs/[orgId]/metrics/top-repos)", () => {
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
      stubRoleAndTopReposQueries({
        role: "owner",
        membershipOrgId: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics/top-repos`);
      const response = await topReposGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(response.status).toBe(403);
    });

    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(null as never));

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics/top-repos`, {
        method: "GET",
      });

      const res = await topReposGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(401);
    });

    it("returns 403 Forbidden for viewers", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      stubRoleAndTopReposQueries({ role: "viewer" });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/metrics/top-repos`, {
        method: "GET",
      });

      const res = await topReposGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(403);
    });
  });

  describe("Leaderboards Aggregation and Sorting", () => {
    it("returns most_active sorted by total_pr_reviews descending and most_violations sorted by critical_violations descending", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      const mockRepos = [
        {
          repoId: "repo-1",
          fullName: "acme/api-service",
          defaultBranch: "main",
          isActive: true,
          totalPrReviews: 500,
          approvedPrs: 480,
          totalGuardrailViolations: 2,
          criticalViolations: 0,
        },
        {
          repoId: "repo-2",
          fullName: "acme/legacy-monolith",
          defaultBranch: "master",
          isActive: true,
          totalPrReviews: 120,
          approvedPrs: 80,
          totalGuardrailViolations: 45,
          criticalViolations: 12,
        },
        {
          repoId: "repo-3",
          fullName: "acme/web-frontend",
          defaultBranch: "main",
          isActive: true,
          totalPrReviews: 350,
          approvedPrs: 310,
          totalGuardrailViolations: 8,
          criticalViolations: 3,
        },
        {
          repoId: "repo-4",
          fullName: "acme/billing-worker",
          defaultBranch: "main",
          isActive: true,
          totalPrReviews: 50,
          approvedPrs: 45,
          totalGuardrailViolations: 1,
          criticalViolations: 1,
        },
        {
          repoId: "repo-5",
          fullName: "acme/infra-scripts",
          defaultBranch: "main",
          isActive: true,
          totalPrReviews: 10,
          approvedPrs: 8,
          totalGuardrailViolations: 0,
          criticalViolations: 0,
        },
        {
          repoId: "repo-6",
          fullName: "acme/internal-docs",
          defaultBranch: "main",
          isActive: true,
          totalPrReviews: 5,
          approvedPrs: 5,
          totalGuardrailViolations: 0,
          criticalViolations: 0,
        },
      ];

      stubRoleAndTopReposQueries({
        role: "owner",
        rows: mockRepos,
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/metrics/top-repos?days=30`,
        {
          method: "GET",
        }
      );

      const res = await topReposGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body.most_active).toBeDefined();
      expect(body.most_violations).toBeDefined();

      // Top 5 max
      expect(body.most_active.length).toBe(5);
      expect(body.most_violations.length).toBe(5);

      // Most active order: 500, 350, 120, 50, 10
      expect(body.most_active[0].repoId).toBe("repo-1");
      expect(body.most_active[0].totalPrReviews).toBe(500);
      expect(body.most_active[0].aiApprovalRate).toBe(96);
      expect(body.most_active[1].repoId).toBe("repo-3");
      expect(body.most_active[2].repoId).toBe("repo-2");

      // Most violations order: 12 critical, 3 critical, 1 critical, 0 critical (repo-1 with 2 total violations), 0 critical (repo-5)
      expect(body.most_violations[0].repoId).toBe("repo-2");
      expect(body.most_violations[0].criticalViolations).toBe(12);
      expect(body.most_violations[1].repoId).toBe("repo-3");
      expect(body.most_violations[1].criticalViolations).toBe(3);
      expect(body.most_violations[2].repoId).toBe("repo-4");
      expect(body.most_violations[2].criticalViolations).toBe(1);
    });
  });
});
