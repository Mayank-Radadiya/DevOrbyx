import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { auth } from "../src/lib/auth";
import { resetTelemetryCache, getOpsOverview, OPS_PAGE_LIMIT } from "../src/lib/admin/telemetry";
import { refreshOpsAction } from "../src/app/admin/overview/actions";
import { requireSuperAdmin } from "../src/lib/auth/super-admin";
import { db, readDb } from "@/db";

type MockDbClient = {
  select: (fields?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbClient;
const readDbMock = readDb as unknown as MockDbClient;

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const SUPER_ADMIN_USER_ID = "00000000-0000-0000-0000-0000000000a1";
const STANDARD_USER_ID = "00000000-0000-0000-0000-0000000000b2";

function mockSessionForUser(userId: string, isSuperAdmin = false) {
  return {
    user: {
      id: userId,
      email: isSuperAdmin ? "admin@devorbit.internal" : "dev@customer.io",
      name: isSuperAdmin ? "devorbit-admin" : "standard-dev",
      githubUsername: isSuperAdmin ? "devorbit-admin" : "standard-dev",
      githubId: isSuperAdmin ? "gh_admin_1" : "gh_user_2",
      avatarUrl: null,
      emailVerified: true,
      isSuperAdmin,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    session: {
      id: `sess_${userId}`,
      userId,
      token: `token_${userId}`,
      expiresAt: new Date(Date.now() + 3600000),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: "127.0.0.1",
      userAgent: "TestAgent/1.0",
    },
  };
}

function mockIsSuperAdminRow(isSuperAdmin: boolean) {
  return spyOn(dbMock, "select").mockImplementation(() => ({
    from: () => ({
      where: () => ({
        limit: () => Promise.resolve([{ isSuperAdmin }]),
      }),
    }),
  }));
}

const mockRunRows = [
  {
    id: "run-1",
    status: "executing",
    repoId: "repo-1",
    createdAt: new Date("2026-09-01T10:00:00Z"),
    updatedAt: new Date("2026-09-04T10:00:00Z"),
    repoFullName: "acme/web",
    orgSlug: "acme-corp",
  },
  {
    id: "run-2",
    status: "awaiting_approval",
    repoId: "repo-2",
    createdAt: new Date("2026-09-02T10:00:00Z"),
    updatedAt: new Date("2026-09-03T10:00:00Z"),
    repoFullName: "globex/api",
    orgSlug: "globex",
  },
];

const mockRepoRows = [
  {
    id: "repo-1",
    fullName: "acme/web",
    ingestionStatus: "ready",
    isActive: true,
    updatedAt: new Date("2026-09-04T09:00:00Z"),
    orgSlug: "acme-corp",
  },
];

/** Mocks the 4 count queries + 2 joined list queries inside getOpsOverview, in call order. */
function mockOpsQueries(seenLimits: number[]) {
  const counts = [7, 12, 2, 20]; // activeRuns, activeRepos, failed24h, total24h
  let callIndex = 0;
  return spyOn(readDbMock, "select").mockImplementation(() => ({
    from: () => {
      callIndex++;
      const idx = callIndex;
      if (idx <= 4) {
        return { where: () => Promise.resolve([{ count: counts[idx - 1] }]) };
      }
      const rows = idx === 5 ? mockRunRows : mockRepoRows;
      const limitFn = (n: number) => {
        seenLimits.push(n);
        return Promise.resolve(rows);
      };
      const orderable = { orderBy: () => ({ limit: limitFn }) };
      const joinable: Record<string, unknown> = {};
      joinable.leftJoin = () => joinable;
      joinable.where = () => orderable;
      joinable.orderBy = orderable.orderBy;
      return joinable;
    },
  }));
}

describe("Task 156: Admin Ops Dashboard", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    resetTelemetryCache();
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    resetTelemetryCache();
  });

  it("super-admin.ts re-exports the zero-trust guard (brief canonical path)", () => {
    expect(typeof requireSuperAdmin).toBe("function");
  });

  it("aggregates active runs, repos, and 24h error rate", async () => {
    const seenLimits: number[] = [];
    activeSpies.push(mockOpsQueries(seenLimits));

    const ops = await getOpsOverview();

    expect(ops.activeRunsCount).toBe(7);
    expect(ops.totalActiveRepos).toBe(12);
    expect(ops.failedRuns24h).toBe(2);
    expect(ops.totalRuns24h).toBe(20);
    expect(ops.errorRate24h).toBeCloseTo(0.1);
    expect(ops.status).toBe("healthy");
    expect(ops.isStale).toBe(false);
    expect(ops.activeRuns.length).toBe(2);
    expect(ops.activeRuns[0].repoFullName).toBe("acme/web");
    expect(ops.activeRuns[0].orgSlug).toBe("acme-corp");
    expect(ops.repos.length).toBe(1);
    expect(ops.repos[0].fullName).toBe("acme/web");
  });

  it("caps list queries at OPS_PAGE_LIMIT even when asked for more", async () => {
    const seenLimits: number[] = [];
    activeSpies.push(mockOpsQueries(seenLimits));

    await getOpsOverview(5000);

    expect(OPS_PAGE_LIMIT).toBe(100);
    expect(seenLimits.length).toBe(2);
    for (const n of seenLimits) {
      expect(n).toBeLessThanOrEqual(OPS_PAGE_LIMIT);
    }
  });

  it("fails closed to an empty unavailable state when the database is down", async () => {
    activeSpies.push(
      spyOn(readDbMock, "select").mockImplementation(() => {
        throw new Error("PostgreSQL connection timeout");
      })
    );

    const ops = await getOpsOverview();

    expect(ops.status).toBe("unavailable");
    expect(ops.isStale).toBe(true);
    expect(ops.activeRuns).toEqual([]);
    expect(ops.repos).toEqual([]);
    expect(ops.errorMessage).toContain("PostgreSQL connection timeout");
  });

  it("refreshOpsAction blocks standard users with Forbidden", async () => {
    activeSpies.push(
      spyOn(authApi, "getSession").mockResolvedValue(mockSessionForUser(STANDARD_USER_ID, false))
    );
    activeSpies.push(mockIsSuperAdminRow(false));

    const res = await refreshOpsAction();

    expect(res.success).toBe(false);
    expect(res.ops).toBeUndefined();
    expect(res.error).toContain("Forbidden");
  });

  it("refreshOpsAction serves platform-wide data to super-admins", async () => {
    activeSpies.push(
      spyOn(authApi, "getSession").mockResolvedValue(mockSessionForUser(SUPER_ADMIN_USER_ID, true))
    );
    activeSpies.push(mockIsSuperAdminRow(true));
    activeSpies.push(mockOpsQueries([]));

    const res = await refreshOpsAction();

    expect(res.success).toBe(true);
    expect(res.ops?.activeRunsCount).toBe(7);
    expect(res.ops?.repos.length).toBe(1);
  });
});
