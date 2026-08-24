import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as chatPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/chat/route";
import { auth } from "../src/lib/auth";
import { db, runs as runsTable, chatSessions, agentEventLogs } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a4444444-4444-4444-4444-444444444444";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testSessionId = "d4444444-4444-4444-4444-444444444444";

const mockOwnedSession = {
  id: testSessionId,
  repoId: testRepoId,
  userId: testUserId,
  title: "Audit Test Session",
  createdAt: new Date("2026-08-24T10:00:00Z"),
  updatedAt: new Date("2026-08-24T10:00:00Z"),
};

const mockActiveRepo = {
  id: testRepoId,
  orgId: testOrgId,
  fullName: "acme/web",
  isActive: true,
};

const mockAuthUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  name: "octodev",
  avatarUrl: "https://github.com/octodev.png",
  githubId: "98765432",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_chat_audit_test",
  userId: testUserId,
  token: "valid_chat_audit_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Chat-Audit-Tester/1.0",
};

const SECRET_QUERY = "where do we hardcode the prod database password?";

describe("Task 61/Phase 7: Chat Audit Trail (agent_event_logs)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let txSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    txSpy = spyOn(db, "transaction").mockImplementation(async (cb: any) => {
      const fakeTx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ id: testOrgId, plan: "pro" }]),
              for: () =>
                Promise.resolve([
                  {
                    id: "usage_1",
                    orgId: testOrgId,
                    activeRepos: 1,
                    monthlyPrReviews: 0,
                    monthlyChatQueries: 0,
                    billingCycleStart: new Date(),
                  },
                ]),
            }),
          }),
        }),
        insert: () => ({
          values: () => ({
            onConflictDoNothing: () => ({
              returning: () => Promise.resolve([]),
            }),
            returning: () => Promise.resolve([{ id: "usage_1" }]),
          }),
        }),
        update: () => ({
          set: () => ({
            where: () => ({
              returning: () =>
                Promise.resolve([
                  {
                    id: "usage_1",
                    orgId: testOrgId,
                    activeRepos: 1,
                    monthlyPrReviews: 0,
                    monthlyChatQueries: 1,
                    billingCycleStart: new Date(),
                  },
                ]),
            }),
          }),
        }),
      };
      return cb(fakeTx);
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    txSpy?.mockRestore();
  });

  it("writes runs + agent_event_logs audit row without leaking raw query text", async () => {
    const secretQuery = SECRET_QUERY;

    let insertedRun: Record<string, unknown> | null = null;
    let insertedEvent: Record<string, unknown> | null = null;

    const selectSpy = spyOn(db, "select").mockImplementation(((fields?: any) => {
      if (fields && fields.role) {
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]),
            }),
          }),
        };
      }
      return {
        from: (table: unknown) => ({
          where: () => ({
            limit: () =>
              Promise.resolve(table === chatSessions ? [mockOwnedSession] : [mockActiveRepo]),
          }),
        }),
      };
    }) as any);

    const insertSpy = spyOn(db, "insert").mockImplementation(((table: unknown) => {
      if (table === runsTable) {
        return {
          values: (vals: Record<string, unknown>) => {
            insertedRun = vals;
            return {
              returning: () => Promise.resolve([{ id: "e1111111-1111-1111-1111-111111111111" }]),
            };
          },
        };
      }
      return {
        values: (vals: Record<string, unknown>) => {
          if (table === agentEventLogs) {
            insertedEvent = vals;
          }
          return Promise.resolve();
        },
      };
    }) as any);

    // Stub global fetch for RAG + LiteLLM proxy calls
    const realFetch = global.fetch;
    global.fetch = (async (input: unknown) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url.includes("/api/internal/repos/")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      // LiteLLM chat/completions — minimal SSE-less JSON is enough for route init
      return new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: testSessionId,
            messages: [{ orgId: testOrgId, role: "user", content: secretQuery }],
          }),
        }
      );
      const res = await chatPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      expect(insertedRun).toMatchObject({
        repoId: testRepoId,
        triggeredByUserId: testUserId,
        status: "completed",
      });
      expect(insertedEvent).not.toBeNull();
      expect((insertedEvent! as Record<string, unknown>).eventType).toBe("chat_request");
      const summaryText = (insertedEvent! as Record<string, unknown>).summaryText as string;
      expect(summaryText).toContain("sha256:");
      expect(summaryText).toContain("len=");
      // Raw query text must never reach the audit trail
      expect(summaryText.includes("prod database password")).toBe(false);
      expect(summaryText.toLowerCase().includes(secretQuery.toLowerCase())).toBe(false);
    } finally {
      selectSpy.mockRestore();
      insertSpy.mockRestore();
      global.fetch = realFetch;
    }
  });

  it("chat still succeeds when the audit write fails (non-fatal)", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation(((fields?: any) => {
      if (fields && fields.role) {
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]),
            }),
          }),
        };
      }
      return {
        from: (table: unknown) => ({
          where: () => ({
            limit: () =>
              Promise.resolve(table === chatSessions ? [mockOwnedSession] : [mockActiveRepo]),
          }),
        }),
      };
    }) as any);

    // Audit tables fail; chatMessages writes must still succeed (route
    // persists the user message outside the audit try/catch).
    const insertSpy = spyOn(db, "insert").mockImplementation(((table: unknown) => ({
      values: () => {
        if (table === runsTable || table === agentEventLogs) {
          throw new Error("audit db down");
        }
        return Promise.resolve();
      },
    })) as any);

    const realFetch = global.fetch;
    global.fetch = (async () =>
      new Response(JSON.stringify([]), { status: 200 })) as unknown as typeof fetch;

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: testSessionId,
            messages: [{ orgId: testOrgId, role: "user", content: "hello" }],
          }),
        }
      );
      const res = await chatPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });
      expect(res.status).toBe(200);
    } finally {
      selectSpy.mockRestore();
      insertSpy.mockRestore();
      global.fetch = realFetch;
    }
  });
});
