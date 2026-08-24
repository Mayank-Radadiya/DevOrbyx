import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";

// Provide fake keys so the lazy Stripe singleton can initialize in unit tests
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_stripe_webhook_tests";
process.env.STRIPE_WEBHOOK_SECRET =
  process.env.STRIPE_WEBHOOK_SECRET || "whsec_stripe_webhook_tests";

import { GET as listGuardrailLogsGet } from "../src/app/api/orgs/[orgId]/guardrails/logs/route";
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

const testUserId = "c1111111-1111-1111-1111-111111111111";
const testOrgId = "c2222222-2222-2222-2222-222222222222";
const testRepoId = "d2222222-2222-2222-2222-222222222222";
const testGuardrailId = "e3333333-3333-3333-3333-333333333333";

const mockAuthUser = {
  id: testUserId,
  email: "security-auditor@devorbit.com",
  name: "auditor",
  avatarUrl: "https://github.com/auditor.png",
  githubId: "87654321",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_guardrail_logs_test_123",
  userId: testUserId,
  token: "valid_guardrail_logs_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "GuardrailLogs-Tester/1.0",
};

let activeSpies: Array<{ mockRestore: () => void }> = [];

function makeGuardrailLogRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "f4444444-4444-4444-4444-444444444444",
    orgId: testOrgId,
    repoId: testRepoId,
    guardrailId: testGuardrailId,
    pullRequestNumber: 101,
    filePath: "src/database/client.ts",
    severity: "critical",
    message: "Direct SQL query detected without parameterization.",
    createdAt: new Date("2026-08-22T12:00:00Z"),
    repo: {
      id: testRepoId,
      fullName: "devorbyx/backend",
    },
    guardrail: {
      id: testGuardrailId,
      name: "No Raw SQL Mutations",
      severity: "strict",
    },
    ...overrides,
  };
}

function stubSelectQueries(opts: {
  role?: string | null;
  total?: number;
  rows?: unknown[];
  onLimitOffset?: (limit: number, offset: number) => void;
}) {
  let selectCallCount = 0;
  const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
    selectCallCount++;
    if (selectCallCount === 1) {
      // Role lookup via getUserOrgRole
      return {
        from: () => ({
          where: () => ({
            limit: async () => (opts.role ? [{ orgId: testOrgId, role: opts.role }] : []),
          }),
        }),
      } as unknown as MockDbChain;
    }

    if (selectCallCount === 2) {
      // Total count query
      return {
        from: () => ({
          where: async () => [{ count: opts.total ?? 1 }],
        }),
      } as unknown as MockDbChain;
    }

    // Paginated joined rows query
    const rows = opts.rows ?? [];
    return {
      from: () => ({
        leftJoin: () => ({
          leftJoin: () => ({
            where: () => ({
              orderBy: () => ({
                limit: (lim: number) => ({
                  offset: async (off: number) => {
                    opts.onLimitOffset?.(lim, off);
                    return rows;
                  },
                }),
              }),
            }),
          }),
        }),
      }),
    } as unknown as MockDbChain;
  });
  activeSpies.push(dbSpy);
}

describe("Task 94: Guardrail Observability Logs API (/api/orgs/[orgId]/guardrails/logs)", () => {
  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("Authentication & RBAC Permissions", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(null as never));

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails/logs`, {
        method: "GET",
      });

      const res = await listGuardrailLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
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

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails/logs`, {
        method: "GET",
      });

      const res = await listGuardrailLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(403);
    });
  });

  describe("Happy Path & Pagination", () => {
    it("returns 200 with paginated guardrail logs with joined repo and guardrail names for viewers", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      stubSelectQueries({
        role: "viewer",
        total: 2,
        rows: [
          makeGuardrailLogRow(),
          makeGuardrailLogRow({
            id: "f5555555-5555-5555-5555-555555555555",
            filePath: "src/auth/jwt.ts",
            severity: "warning",
            message: "Missing token expiration configuration.",
          }),
        ],
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails/logs`, {
        method: "GET",
      });

      const res = await listGuardrailLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body.logs).toBeDefined();
      expect(body.data).toBeDefined();
      expect(body.logs.length).toBe(2);
      expect(body.logs[0].filePath).toBe("src/database/client.ts");
      expect(body.logs[0].severity).toBe("critical");
      expect(body.logs[0].repo?.fullName).toBe("devorbyx/backend");
      expect(body.logs[0].guardrail?.name).toBe("No Raw SQL Mutations");
      expect(body.pagination).toEqual({
        total: 2,
        limit: 20,
        offset: 0,
        hasMore: false,
      });
    });

    it("applies limit and offset and computes hasMore correctly", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      let seenLimit = -1;
      let seenOffset = -1;

      stubSelectQueries({
        role: "viewer",
        total: 5,
        rows: [makeGuardrailLogRow()],
        onLimitOffset: (lim, off) => {
          seenLimit = lim;
          seenOffset = off;
        },
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/guardrails/logs?limit=2&offset=2`,
        { method: "GET" }
      );

      const res = await listGuardrailLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(seenLimit).toBe(2);
      expect(seenOffset).toBe(2);
      expect(body.pagination).toEqual({
        total: 5,
        limit: 2,
        offset: 2,
        hasMore: true, // 2 + 1 < 5
      });
    });
  });

  describe("Query Filtering", () => {
    it("supports guardrail_id, repo_id, and severity filters", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );

      stubSelectQueries({
        role: "maintainer",
        total: 1,
        rows: [
          makeGuardrailLogRow({
            guardrailId: testGuardrailId,
            repoId: testRepoId,
            severity: "critical",
          }),
        ],
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/guardrails/logs?guardrailId=${testGuardrailId}&repoId=${testRepoId}&severity=critical`,
        { method: "GET" }
      );

      const res = await listGuardrailLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.logs.length).toBe(1);
      expect(body.logs[0].severity).toBe("critical");
    });
  });

  describe("Validation Errors", () => {
    it("returns 400 when limit is out of range", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );
      stubSelectQueries({ role: "viewer" });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/guardrails/logs?limit=0`,
        { method: "GET" }
      );

      const res = await listGuardrailLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("Invalid query parameters");
    });

    it("returns 400 when guardrailId is not a valid UUID", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );
      stubSelectQueries({ role: "viewer" });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/guardrails/logs?guardrailId=invalid-uuid`,
        { method: "GET" }
      );

      const res = await listGuardrailLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("Invalid query parameters");
    });

    it("returns 400 when severity is an invalid enum value", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        } as never)
      );
      stubSelectQueries({ role: "viewer" });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/guardrails/logs?severity=fatal_danger`,
        { method: "GET" }
      );

      const res = await listGuardrailLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("Invalid query parameters");
    });
  });
});
