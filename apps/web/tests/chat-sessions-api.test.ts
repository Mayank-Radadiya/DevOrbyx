import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  GET as listSessions,
  POST as createSession,
} from "../src/app/api/orgs/[orgId]/repos/[repoId]/chat/sessions/route";
import {
  GET as getSessionDetail,
  DELETE as deleteSession,
} from "../src/app/api/orgs/[orgId]/repos/[repoId]/chat/sessions/[sessionId]/route";
import { auth } from "../src/lib/auth";
import * as auditLoggerModule from "../src/lib/audit-logger";
import { db, chatMessages, chatSessions, repos } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const dbClient = db as unknown as {
  select: (...args: unknown[]) => unknown;
  insert: (table?: unknown) => unknown;
  delete: (table?: unknown) => unknown;
};

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testSessionId = "e1111111-1111-1111-1111-111111111111";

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
  id: "sess_chat_sessions_test_123",
  userId: testUserId,
  token: "valid_chat_sessions_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Chat-Sessions-Tester/1.0",
};

function makeSession(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: testSessionId,
    repoId: testRepoId,
    userId: testUserId,
    title: "New Conversation",
    createdAt: new Date("2026-08-24T10:00:00Z"),
    updatedAt: new Date("2026-08-24T10:00:00Z"),
    ...overrides,
  };
}

function makeMessage(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "f1111111-1111-1111-1111-111111111111",
    sessionId: testSessionId,
    role: "user" as const,
    content: "Hello brain",
    contextUsed: null,
    createdAt: new Date("2026-08-24T10:01:00Z"),
    ...overrides,
  };
}

/**
 * Recursively collects drizzle column names (`name` props) from captured
 * where/orderBy args, guarding against circular references.
 */
function collectNames(value: unknown, acc: Set<string> = new Set(), seen = new WeakSet()) {
  if (!value || typeof value !== "object" || seen.has(value)) return acc;
  seen.add(value);
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === "name" && typeof v === "string") acc.add(v);
    collectNames(v, acc, seen);
  }
  return acc;
}

type QueryHandlers = {
  repo?: () => unknown[];
  sessionsList?: () => unknown[];
  session?: () => unknown[];
  messages?: () => unknown[];
};

/**
 * Mirrors createSelectMock from chat-api.test.ts: RBAC lookup keyed on the
 * projected `role` field, then dispatches on the `from(<table>)` identity.
 */
function createSelectMock(
  userRole: string | null,
  handlers: QueryHandlers,
  capturedWhere: unknown[][] = [],
  capturedOrderBy: unknown[][] = []
) {
  return spyOn(dbClient, "select").mockImplementation(((fields?: any) => {
    if (fields && fields.role) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(userRole ? [{ orgId: testOrgId, role: userRole }] : []),
          }),
        }),
      };
    }

    const resolveHandler = (table: unknown): (() => unknown[]) | undefined => {
      if (table === repos) return handlers.repo;
      if (table === chatMessages) return handlers.messages;
      if (table === chatSessions) return handlers.session ?? handlers.sessionsList;
      return undefined;
    };

    return {
      from: (table: unknown) => ({
        where: (...args: unknown[]) => {
          capturedWhere.push(args);
          return {
            limit: () => Promise.resolve(resolveHandler(table)?.() ?? []),
            orderBy: (...orderArgs: unknown[]) => {
              capturedOrderBy.push(orderArgs);
              return Promise.resolve(resolveHandler(table)?.() ?? []);
            },
          };
        },
      }),
    };
  }) as any);
}

describe("Task 2: Chat Sessions CRUD API Suite", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn> | null = null;
  let insertSpy: ReturnType<typeof spyOn> | null = null;
  let deleteSpy: ReturnType<typeof spyOn> | null = null;
  let auditSpy: ReturnType<typeof spyOn> | null = null;
  let deleteCallCount = 0;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    auditSpy = spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({
      success: true,
      id: "audit-entry-uuid",
    });
    deleteCallCount = 0;
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    auditSpy?.mockRestore();
    selectSpy?.mockRestore();
    insertSpy?.mockRestore();
    deleteSpy?.mockRestore();
    selectSpy = null;
    insertSpy = null;
    deleteSpy = null;
    auditSpy = null;
  });

  describe("GET /api/orgs/[orgId]/repos/[repoId]/chat/sessions", () => {
    it("returns sessions filtered by userId AND repoId, newest activity first", async () => {
      const capturedWhere: unknown[][] = [];
      const capturedOrderBy: unknown[][] = [];
      const owned = [
        makeSession(),
        makeSession({
          id: "e2222222-2222-2222-2222-222222222222",
          updatedAt: new Date("2026-08-24T09:00:00Z"),
        }),
      ];
      selectSpy = createSelectMock(
        "contributor",
        { repo: () => [{ id: testRepoId, isActive: true }], sessionsList: () => owned },
        capturedWhere,
        capturedOrderBy
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat/sessions`,
        { method: "GET" }
      );
      const res = await listSessions(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.sessions).toEqual(JSON.parse(JSON.stringify(owned)));

      const sessionWhere = capturedWhere.find((args) => {
        const names = collectNames(args);
        return names.has("repo_id") && names.has("user_id");
      });
      expect(sessionWhere).toBeDefined();

      // The userId filter must bind the caller's id, not just reference the column
      const boundValues = new Set<string>();
      (function collectStrings(v: unknown, seen = new WeakSet()) {
        if (!v || seen.has(v)) return;
        if (typeof v === "string") {
          boundValues.add(v);
          return;
        }
        if (typeof v !== "object") return;
        seen.add(v);
        for (const child of Object.values(v as Record<string, unknown>))
          collectStrings(child, seen);
      })(sessionWhere);
      expect(boundValues.has(testUserId)).toBe(true);

      expect(capturedOrderBy.some((args) => collectNames(args).has("updated_at"))).toBe(true);
    });

    it("returns 404 when repo does not belong to org (cross-tenant isolation)", async () => {
      selectSpy = createSelectMock("contributor", { repo: () => [] });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat/sessions`,
        { method: "GET" }
      );
      const res = await listSessions(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toBeDefined();
    });

    it("returns 404 when repository is inactive (guard filters isActive = true)", async () => {
      const capturedWhere: unknown[][] = [];
      // DB applies eq(repos.isActive, true); simulate by yielding no row and
      // assert the guard query actually filters on the is_active column.
      selectSpy = createSelectMock("contributor", { repo: () => [] }, capturedWhere);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat/sessions`,
        { method: "GET" }
      );
      const res = await listSessions(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(404);
      expect(capturedWhere.some((args) => collectNames(args).has("is_active"))).toBe(true);
    });
  });

  describe("POST /api/orgs/[orgId]/repos/[repoId]/chat/sessions", () => {
    it("inserts session scoped to repoId + caller userId and returns 201 with session", async () => {
      const created = makeSession();
      let capturedTable: unknown = null;
      let capturedValues: Record<string, unknown> | null = null;

      selectSpy = createSelectMock("contributor", {
        repo: () => [{ id: testRepoId, isActive: true }],
      });
      insertSpy = spyOn(dbClient, "insert").mockImplementation(((table?: unknown) => {
        capturedTable = table;
        return {
          values: (vals: Record<string, unknown>) => {
            capturedValues = vals;
            return { returning: () => Promise.resolve([created]) };
          },
        };
      }) as any);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat/sessions`,
        { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }
      );
      const res = await createSession(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.session).toEqual(JSON.parse(JSON.stringify(created)));
      expect(capturedTable).toBe(chatSessions);
      const inserted = capturedValues as Record<string, unknown> | null;
      expect(inserted?.repoId).toBe(testRepoId);
      expect(inserted?.userId).toBe(testUserId);
    });
  });

  describe("GET /api/orgs/[orgId]/repos/[repoId]/chat/sessions/[sessionId]", () => {
    it("returns session with messages ordered createdAt ASC", async () => {
      const capturedOrderBy: unknown[][] = [];
      const session = makeSession();
      const messages = [
        makeMessage(),
        makeMessage({
          id: "f2222222-2222-2222-2222-222222222222",
          role: "assistant" as const,
          content: "Hi human",
          createdAt: new Date("2026-08-24T10:02:00Z"),
        }),
      ];
      selectSpy = createSelectMock(
        "contributor",
        {
          repo: () => [{ id: testRepoId, isActive: true }],
          session: () => [session],
          messages: () => messages,
        },
        [],
        capturedOrderBy
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat/sessions/${testSessionId}`,
        { method: "GET" }
      );
      const res = await getSessionDetail(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, sessionId: testSessionId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      const serialized = JSON.parse(JSON.stringify({ session, messages }));
      expect(data.session).toEqual(serialized.session);
      expect(data.messages).toEqual(serialized.messages);
      expect(new Date(data.messages[0].createdAt) < new Date(data.messages[1].createdAt)).toBe(
        true
      );
      expect(capturedOrderBy.some((args) => collectNames(args).has("created_at"))).toBe(true);
    });

    it("returns 404 when another user owns the session (ownership isolation)", async () => {
      selectSpy = createSelectMock("contributor", {
        repo: () => [{ id: testRepoId, isActive: true }],
        session: () => [],
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat/sessions/${testSessionId}`,
        { method: "GET" }
      );
      const res = await getSessionDetail(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, sessionId: testSessionId }),
      });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toBeDefined();
    });
  });

  describe("DELETE /api/orgs/[orgId]/repos/[repoId]/chat/sessions/[sessionId]", () => {
    it("deletes owned session, writes audit log, returns { success: true }", async () => {
      const session = makeSession();
      selectSpy = createSelectMock("contributor", {
        repo: () => [{ id: testRepoId, isActive: true }],
        session: () => [session],
      });
      let deletedTable: unknown = null;
      deleteSpy = spyOn(dbClient, "delete").mockImplementation(((table?: unknown) => {
        deletedTable = table;
        deleteCallCount += 1;
        return { where: () => Promise.resolve([]) };
      }) as any as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat/sessions/${testSessionId}`,
        { method: "DELETE" }
      );
      const res = await deleteSession(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, sessionId: testSessionId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(deleteCallCount).toBe(1);
      expect(deletedTable).toBe(chatSessions);
      expect(auditSpy).toHaveBeenCalledTimes(1);
    });

    it("returns 404 and skips delete when session belongs to another user", async () => {
      selectSpy = createSelectMock("contributor", {
        repo: () => [{ id: testRepoId, isActive: true }],
        session: () => [],
      });
      let notOwnedDeletedTable: unknown = null;
      deleteSpy = spyOn(dbClient, "delete").mockImplementation(((table?: unknown) => {
        notOwnedDeletedTable = table;
        deleteCallCount += 1;
        return { where: () => Promise.resolve([]) };
      }) as any as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat/sessions/${testSessionId}`,
        { method: "DELETE" }
      );
      const res = await deleteSession(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, sessionId: testSessionId }),
      });

      expect(res.status).toBe(404);
      expect(deleteCallCount).toBe(0);
      expect(notOwnedDeletedTable).toBeNull();
      expect(auditSpy).not.toHaveBeenCalled();
    });
  });
});
