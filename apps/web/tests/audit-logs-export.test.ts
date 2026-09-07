import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";

import { GET as exportAuditLogsGet } from "../src/app/api/orgs/[orgId]/audit-logs/export/route";
import { SYSTEM_ACTOR_EMAIL } from "../src/app/api/orgs/[orgId]/audit-logs/export/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  leftJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => Promise<unknown[]> & MockDbChain;
  orderBy: (order?: unknown) => MockDbChain;
  limit: (n: number) => Promise<unknown[]> & MockDbChain;
  offset: (n: number) => Promise<unknown[]>;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;

const ownerUserId = "a1111111-1111-1111-1111-111111111111";
const orgA = "b1111111-1111-1111-1111-111111111111";
const orgB = "b2222222-2222-2222-2222-222222222222";

const mockAuthUser = {
  id: ownerUserId,
  email: "owner@org-a.com",
  name: "owneruser",
  avatarUrl: "https://github.com/owneruser.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_audit_export_test",
  userId: ownerUserId,
  token: "valid_audit_export_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Audit-Export-Tester/1.0",
};

const activeSpies: Array<ReturnType<typeof spyOn>> = [];

function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
  activeSpies.push(spy);
  return spy;
}

function mockSession() {
  trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
    user: mockAuthUser,
    session: mockAuthSession,
  } as never);
}

/** Role lookup is always the first db.select call (via getUserOrgRole). */
function mockRoleLookup(role: string | null) {
  return {
    from: () => ({
      where: () => ({
        limit: async () => (role ? [{ orgId: orgA, role }] : []),
      }),
    }),
  } as unknown as MockDbChain;
}

/**
 * Role lookup is the first db.select call; every later call consumes the
 * next batch from a cursor shared across calls (mirrors limit/offset paging).
 */
function mockExportSelect(role: string | null, batches: unknown[][]) {
  let selectCallCount = 0;
  let batchIndex = 0;
  const rowsMock = {
    from: () => ({
      leftJoin: () => ({
        where: () => ({
          orderBy: () => ({
            limit: () => ({
              offset: async () => batches[batchIndex++] ?? [],
            }),
          }),
        }),
      }),
    }),
  } as unknown as MockDbChain;
  return () => {
    selectCallCount++;
    if (selectCallCount === 1) return mockRoleLookup(role);
    return rowsMock;
  };
}

function orgARow(i: number) {
  return {
    id: `log-a-${i}`,
    action: "run.approved",
    actorId: ownerUserId,
    targetType: "run",
    targetId: `run-a-${i}`,
    metadata: { repoId: "repo-a", note: "Approved via UI" },
    createdAt: new Date("2026-08-22T10:00:00Z"),
    actorEmail: "owner@org-a.com",
  };
}

describe("Task 174: Audit Logs CSV Export API", () => {
  afterEach(() => {
    while (activeSpies.length > 0) {
      activeSpies.pop()?.mockRestore();
    }
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue(null as never);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${orgA}/audit-logs/export`, {
      method: "GET",
    });
    const res = await exportAuditLogsGet(req, {
      params: Promise.resolve({ orgId: orgA }),
    });

    expect(res.status).toBe(401);
  });

  it("returns 403 Forbidden for maintainer (owner-only export)", async () => {
    mockSession();
    trackSpy(spyOn(dbMock, "select")).mockReturnValue(mockRoleLookup("maintainer"));

    const req = new NextRequest(`http://localhost:3000/api/orgs/${orgA}/audit-logs/export`, {
      method: "GET",
    });
    const res = await exportAuditLogsGet(req, {
      params: Promise.resolve({ orgId: orgA }),
    });

    expect(res.status).toBe(403);
  });

  it("returns 403 Forbidden on cross-tenant export (owner of A requests B)", async () => {
    mockSession();
    // No membership row for org B -> withRole fails closed.
    trackSpy(spyOn(dbMock, "select")).mockReturnValue(mockRoleLookup(null));

    const req = new NextRequest(`http://localhost:3000/api/orgs/${orgB}/audit-logs/export`, {
      method: "GET",
    });
    const res = await exportAuditLogsGet(req, {
      params: Promise.resolve({ orgId: orgB }),
    });

    expect(res.status).toBe(403);
  });

  it("returns 400 for out-of-range ?days", async () => {
    mockSession();
    trackSpy(spyOn(dbMock, "select")).mockReturnValue(mockRoleLookup("owner"));

    for (const days of ["0", "91", "999"]) {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${orgA}/audit-logs/export?days=${days}`,
        { method: "GET" }
      );
      const res = await exportAuditLogsGet(req, {
        params: Promise.resolve({ orgId: orgA }),
      });
      expect(res.status).toBe(400);
    }
  });

  it("Export Tenant Leakage Test: owner of A gets header + 5 A-rows, zero B-data", async () => {
    mockSession();
    const orgARows = [0, 1, 2, 3, 4].map(orgARow);

    trackSpy(spyOn(dbMock, "select")).mockImplementation(mockExportSelect("owner", [orgARows]));

    const req = new NextRequest(`http://localhost:3000/api/orgs/${orgA}/audit-logs/export`, {
      method: "GET",
    });
    const res = await exportAuditLogsGet(req, {
      params: Promise.resolve({ orgId: orgA }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    expect(res.headers.get("Content-Disposition")).toContain('filename="audit_logs.csv"');

    const csv = await res.text();
    const lines = csv.split("\n");
    expect(lines.length).toBe(6); // 1 header + 5 rows
    expect(lines[0]).toBe(
      "id,created_at,action,actor_id,actor_email,target_type,target_id,metadata"
    );
    for (let i = 0; i < 5; i++) {
      expect(lines[i + 1]).toContain(`run-a-${i}`);
      expect(lines[i + 1]).toContain("owner@org-a.com");
    }
    // Zero data belonging to Org B may leak into the export.
    expect(csv).not.toContain("org-b");
    expect(csv).not.toContain("evil@org-b.com");
    expect(csv).not.toContain("run-b-");
  });

  it("renders system actions with the system fallback email", async () => {
    mockSession();
    const systemRow = {
      id: "log-system-1",
      action: "run.cancelled",
      actorId: null,
      targetType: "run",
      targetId: "run-sys-1",
      metadata: { reason: "7-day budget timeout" },
      createdAt: new Date("2026-08-22T12:00:00Z"),
      actorEmail: null,
    };

    trackSpy(spyOn(dbMock, "select")).mockImplementation(mockExportSelect("owner", [[systemRow]]));

    const req = new NextRequest(`http://localhost:3000/api/orgs/${orgA}/audit-logs/export`, {
      method: "GET",
    });
    const res = await exportAuditLogsGet(req, {
      params: Promise.resolve({ orgId: orgA }),
    });

    expect(res.status).toBe(200);
    const csv = await res.text();
    expect(csv.split("\n").length).toBe(2);
    expect(csv).toContain(SYSTEM_ACTOR_EMAIL);
  });

  it("pages through multiple batches without dropping rows", async () => {
    mockSession();
    const batchOne = Array.from({ length: 1000 }, (_, i) => orgARow(i));
    const batchTwo = [orgARow(1000)];

    trackSpy(spyOn(dbMock, "select")).mockImplementation(
      mockExportSelect("owner", [batchOne, batchTwo])
    );

    const req = new NextRequest(`http://localhost:3000/api/orgs/${orgA}/audit-logs/export`, {
      method: "GET",
    });
    const res = await exportAuditLogsGet(req, {
      params: Promise.resolve({ orgId: orgA }),
    });

    expect(res.status).toBe(200);
    const csv = await res.text();
    expect(csv.split("\n").length).toBe(1 + 1001);
  });
});
