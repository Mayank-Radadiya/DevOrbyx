import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";

// Provide fake keys so the lazy Stripe singleton can initialize in unit tests
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_stripe_webhook_tests";
process.env.STRIPE_WEBHOOK_SECRET =
  process.env.STRIPE_WEBHOOK_SECRET || "whsec_stripe_webhook_tests";

import { GET as listAiActionsGet } from "../src/app/api/orgs/[orgId]/ai-actions/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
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

const mockAuthUser = {
  id: testUserId,
  email: "viewer@devorbit.com",
  name: "vieweruser",
  avatarUrl: "https://github.com/vieweruser.png",
  githubId: "87654321",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_ai_actions_test_123",
  userId: testUserId,
  token: "valid_ai_actions_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "AiActions-Tester/1.0",
};

function makeActionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "d1111111-1111-1111-1111-111111111111",
    orgId: testOrgId,
    repoId: "d2222222-2222-2222-2222-222222222222",
    actionType: "pr_review",
    githubNumber: 123,
    githubUrl: "https://github.com/facebook/react/pull/123",
    summary: "All guardrails passed.",
    status: "approved",
    createdAt: new Date("2026-08-22T10:00:00Z"),
    repoName: "facebook/react",
    ...overrides,
  };
}

/**
 * Stubs the three select queries the route performs:
 * 1. Role lookup (getUserOrgRole)
 * 2. Total count
 * 3. Paginated joined rows
 */
let activeSpies: Array<{ mockRestore: () => void }> = [];

function stubSelectQueries(opts: {
  role?: string;
  total?: number;
  rows?: unknown[];
  onLimitOffset?: (limit: number, offset: number) => void;
}) {
  let selectCallCount = 0;
  const spy = spyOn(dbMock, "select").mockImplementation(() => {
    selectCallCount++;
    if (selectCallCount === 1) {
      // Role lookup via getUserOrgRole
      return {
        from: () => ({
          where: () => ({
            limit: async () => [{ orgId: testOrgId, role: opts.role ?? "viewer" }],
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
        innerJoin: () => ({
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
    } as unknown as MockDbChain;
  });
  activeSpies.push(spy);
  return spy;
}

describe("Task 81: AI Action History List API (/api/orgs/[orgId]/ai-actions)", () => {
  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("Authentication", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(null as never));

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/ai-actions`, {
        method: "GET",
      });

      const res = await listAiActionsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.error).toContain("Unauthorized");
    });
  });

  describe("Happy Path & Pagination", () => {
    it("returns 200 with paginated actions including repository names", async () => {
      spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      stubSelectQueries({
        total: 2,
        rows: [
          makeActionRow(),
          makeActionRow({
            id: "d3333333-3333-3333-3333-333333333333",
            actionType: "issue_triage",
            githubNumber: 42,
            githubUrl: "https://github.com/facebook/react/issues/42",
            status: "triaged",
            repoName: "vercel/next.js",
          }),
        ],
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/ai-actions`, {
        method: "GET",
      });

      const res = await listAiActionsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body.actions).toBeDefined();
      expect(body.data).toBeDefined();
      expect(body.actions.length).toBe(2);
      expect(body.actions[0].repoName).toBe("facebook/react");
      expect(body.actions[0].actionType).toBe("pr_review");
      expect(body.actions[0].status).toBe("approved");
      expect(body.actions[1].repoName).toBe("vercel/next.js");
      expect(body.actions[1].actionType).toBe("issue_triage");
      // Default limit of 20 per spec
      expect(body.pagination).toEqual({
        total: 2,
        limit: 20,
        offset: 0,
        hasMore: false,
      });
    });

    it("applies limit and offset and computes hasMore correctly", async () => {
      spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      let seenLimit = -1;
      let seenOffset = -1;
      stubSelectQueries({
        total: 3,
        rows: [makeActionRow()],
        onLimitOffset: (lim, off) => {
          seenLimit = lim;
          seenOffset = off;
        },
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/ai-actions?limit=1&offset=1`,
        { method: "GET" }
      );

      const res = await listAiActionsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(seenLimit).toBe(1);
      expect(seenOffset).toBe(1);
      expect(body.pagination).toEqual({
        total: 3,
        limit: 1,
        offset: 1,
        hasMore: true, // 1 + 1 < 3
      });
    });

    it("supports repoId and action_type filters without erroring", async () => {
      spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      stubSelectQueries({
        total: 1,
        rows: [makeActionRow({ actionType: "issue_triage", status: "spam" })],
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/ai-actions?repoId=d2222222-2222-2222-2222-222222222222&action_type=issue_triage`,
        { method: "GET" }
      );

      const res = await listAiActionsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.actions[0].actionType).toBe("issue_triage");
      expect(body.total === undefined || typeof body.total === "undefined").toBe(true);
    });
  });

  describe("Validation", () => {
    it("returns 400 when limit is below the minimum", async () => {
      spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);
      // Role lookup happens in middleware before query validation
      stubSelectQueries({});

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/ai-actions?limit=0`,
        { method: "GET" }
      );

      const res = await listAiActionsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("Invalid query parameters");
    });

    it("returns 400 when repoId is not a UUID", async () => {
      spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);
      stubSelectQueries({});

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/ai-actions?repoId=not-a-uuid`,
        { method: "GET" }
      );

      const res = await listAiActionsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("Invalid query parameters");
    });

    it("returns 400 when action_type is not a valid enum value", async () => {
      spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);
      stubSelectQueries({});

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/ai-actions?action_type=hack_the_planet`,
        { method: "GET" }
      );

      const res = await listAiActionsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("Invalid query parameters");
    });
  });
});
