import { afterEach, describe, expect, it, beforeEach, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { GET as getDoraMetricsHandler } from "../src/app/api/orgs/[orgId]/analytics/dora/route";
import { auth } from "../src/lib/auth";
import * as doraModule from "../src/lib/dora";
import * as rbacModule from "../src/lib/rbac";

// bun spyOn mutates the shared module namespace; restore so mocks do not
// leak into other test files during a full-suite run.
const spies: any[] = [];
const trackedSpyOn: typeof spyOn = ((obj: any, key: string) => {
  const mock = spyOn(obj, key);
  spies.push(mock);
  return mock;
}) as typeof spyOn;

afterEach(() => {
  for (const mock of spies) mock.mockRestore();
  spies.length = 0;
});

describe("DORA Analytics API (/api/orgs/[orgId]/analytics/dora)", () => {
  const testUserId = "c1111111-1111-1111-1111-111111111111";
  const testOrgId = "c2222222-2222-2222-2222-222222222222";

  const mockAuthUser = {
    id: testUserId,
    email: "maintainer@devorbit.com",
    name: "Maintainer User",
    avatarUrl: "https://github.com/maintainer.png",
    githubId: "12345678",
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockAuthSession = {
    id: "sess_dora_test_123",
    userId: testUserId,
    token: "valid_session_token",
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
    ipAddress: "127.0.0.1",
    userAgent: "DoraApi-Tester/1.0",
  };

  const mockDoraResult: doraModule.DoraMetricsResult = {
    summary: {
      startDate: "2026-08-01",
      endDate: "2026-08-30",
      days: 30,
      totalDeployments: 10,
      avgDailyDeployments: 0.33,
      dailyDeploymentFrequency: 0.33,
      medianLeadTimeMinutes: 45,
      changeFailureRate: 10.0,
      failedDeployments: 1,
      meanTimeToRecoveryMinutes: 35.5,
      totalIncidents: 2,
      resolvedIncidents: 2,
      activeIncidents: 0,
    },
    timeSeries: [
      {
        date: "2026-08-20",
        deployments: 2,
        failedDeployments: 0,
        changeFailureRate: 0,
        medianLeadTimeMinutes: 30,
        meanTimeToRecoveryMinutes: 0,
        totalIncidents: 0,
        resolvedIncidents: 0,
      },
      {
        date: "2026-08-21",
        deployments: 1,
        failedDeployments: 1,
        changeFailureRate: 100,
        medianLeadTimeMinutes: 60,
        meanTimeToRecoveryMinutes: 35.5,
        totalIncidents: 1,
        resolvedIncidents: 1,
      },
    ],
    recentIncidents: [
      {
        id: "inc-1",
        repoId: "repo-1",
        repoName: "acme-corp/api-gateway",
        title: "500 Internal Errors on Checkout",
        status: "resolved",
        severity: "sev1",
        causedByDeploymentId: "dep-1",
        createdAt: "2026-08-21T10:00:00.000Z",
        resolvedAt: "2026-08-21T10:35:30.000Z",
        durationMinutes: 35.5,
      },
    ],
  };

  beforeEach(() => {
    // Mock authentication
    trackedSpyOn(auth.api, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    } as any);

    // Mock RBAC
    trackedSpyOn(rbacModule, "getUserOrgRole").mockResolvedValue("maintainer");
    trackedSpyOn(rbacModule, "hasRequiredRole").mockReturnValue(true);

    // Mock getDoraMetrics
    trackedSpyOn(doraModule, "getDoraMetrics").mockResolvedValue(mockDoraResult);
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    trackedSpyOn(auth.api, "getSession").mockResolvedValue(null as any);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/analytics/dora`);
    const res = await getDoraMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(401);
  });

  it("returns 403 Forbidden if user is a viewer without maintainer permissions", async () => {
    trackedSpyOn(rbacModule, "getUserOrgRole").mockResolvedValue("viewer");
    trackedSpyOn(rbacModule, "hasRequiredRole").mockReturnValue(false);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/analytics/dora`);
    const res = await getDoraMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(403);
  });

  it("returns 200 with full DORA metrics data for authorized maintainer", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/analytics/dora?days=30`
    );
    const res = await getDoraMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.summary).toBeDefined();
    expect(data.summary.changeFailureRate).toBe(10.0);
    expect(data.summary.meanTimeToRecoveryMinutes).toBe(35.5);
    expect(data.summary.totalDeployments).toBe(10);
    expect(data.summary.medianLeadTimeMinutes).toBe(45);
    expect(data.timeSeries).toHaveLength(2);
    expect(data.recentIncidents).toHaveLength(1);
    expect(data.recentIncidents[0].title).toBe("500 Internal Errors on Checkout");
  });

  it("handles custom startDate and endDate query parameters", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/analytics/dora?startDate=2026-08-01&endDate=2026-08-25`
    );
    const res = await getDoraMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(200);
  });

  it("returns 400 when days parameter is invalid", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/analytics/dora?days=500`
    );
    const res = await getDoraMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(400);
  });
});
