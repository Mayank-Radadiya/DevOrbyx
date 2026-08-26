import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { GET as getQualityMetricsHandler } from "../src/app/api/orgs/[orgId]/analytics/quality/route";
import { auth } from "../src/lib/auth";
import * as qualityModule from "../src/lib/quality";
import * as rbacModule from "../src/lib/rbac";

describe("Quality Analytics API (/api/orgs/[orgId]/analytics/quality)", () => {
  // bun spyOn mutates the shared module namespace; without restoring, mocks
  // leak into other test files in a full-suite run.
  const spies: ReturnType<typeof spyOn>[] = [];
  const trackedSpyOn: typeof spyOn = (obj: any, key: any) => {
    const mock = spyOn(obj, key);
    spies.push(mock);
    return mock;
  };

  afterEach(() => {
    for (const mock of spies) mock.mockRestore();
    spies.length = 0;
  });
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
    id: "sess_quality_test_123",
    userId: testUserId,
    token: "valid_session_token",
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
    ipAddress: "127.0.0.1",
    userAgent: "QualityApi-Tester/1.0",
  };

  const mockQualityResult: qualityModule.QualityMetricsResult & { includeBots: boolean } = {
    summary: {
      totalPRs: 42,
      avgPrSizeLines: 125,
      medianPrSizeLines: 150,
      avgReviewTimeMinutes: 90,
      churnRatePercent: 5,
    },
    scatter: [
      { prNumber: 101, sizeLines: 120, reviewMinutes: 45, isRevert: false },
      { prNumber: 102, sizeLines: 85000, reviewMinutes: 2880, isRevert: false },
    ],
    includeBots: false,
  };

  beforeEach(() => {
    trackedSpyOn(auth.api, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    } as any);

    trackedSpyOn(rbacModule, "getUserOrgRole").mockResolvedValue("maintainer");
    trackedSpyOn(rbacModule, "hasRequiredRole").mockReturnValue(true);
    trackedSpyOn(qualityModule, "getQualityMetrics").mockResolvedValue(mockQualityResult);
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    trackedSpyOn(auth.api, "getSession").mockResolvedValue(null as any);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/analytics/quality`);
    const res = await getQualityMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(401);
  });

  it("returns 403 Forbidden for viewers", async () => {
    trackedSpyOn(rbacModule, "getUserOrgRole").mockResolvedValue("viewer");
    trackedSpyOn(rbacModule, "hasRequiredRole").mockReturnValue(false);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/analytics/quality`);
    const res = await getQualityMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(403);
  });

  it("returns 200 with quality metrics for authorized maintainer", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/analytics/quality?days=30`
    );
    const res = await getQualityMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.summary.totalPRs).toBe(42);
    expect(data.summary.avgPrSizeLines).toBe(125);
    expect(data.summary.avgReviewTimeMinutes).toBe(90);
    expect(data.summary.churnRatePercent).toBe(5);
    expect(data.scatter).toHaveLength(2);
    expect(data.includeBots).toBe(false);
  });

  it("forwards includeBots=true to the aggregation layer", async () => {
    const spy = spyOn(qualityModule, "getQualityMetrics").mockResolvedValue(mockQualityResult);

    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/analytics/quality?includeBots=true`
    );
    await getQualityMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(spy).toHaveBeenCalled();
    const calls = spy.mock.calls;
    const lastCall = calls[calls.length - 1];
    expect(lastCall[0].includeBots).toBe(true);
  });

  it("handles custom startDate and endDate parameters", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/analytics/quality?startDate=2026-08-01&endDate=2026-08-25`
    );
    const res = await getQualityMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });
    expect(res.status).toBe(200);
  });

  it("returns 400 when days parameter is invalid", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/analytics/quality?days=500`
    );
    const res = await getQualityMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 400 when startDate is after endDate", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/analytics/quality?startDate=2026-08-25&endDate=2026-08-01`
    );
    const res = await getQualityMetricsHandler(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });
    expect(res.status).toBe(400);
  });
});
