import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import * as aiModule from "ai";
import { POST as chatPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/chat/route";
import { auth } from "../src/lib/auth";
import { db, chatMessages, chatSessions } from "../src/db";
import * as vectorSearchModule from "../src/lib/ai/vector-search";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const dbClient = db as unknown as {
  select: (...args: unknown[]) => unknown;
  insert: (table?: unknown) => unknown;
  update: (table?: unknown) => unknown;
};

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testSessionId = "d1111111-1111-1111-1111-111111111111";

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
  id: "sess_chat_persist_test_123",
  userId: testUserId,
  token: "valid_chat_persist_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Chat-Persistence-Tester/1.0",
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

type QueryHandlers = {
  repo?: () => unknown[];
  session?: () => unknown[];
};

/**
 * Table-dispatched select mock mirroring chat-sessions-api.test.ts:
 * RBAC lookup keyed on projected `role`, then dispatch on `from(<table>)`.
 */
function createSelectMock(userRole: string | null, handlers: QueryHandlers = {}) {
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
      if (table === chatSessions) return handlers.session;
      return handlers.repo;
    };

    return {
      from: (table: unknown) => ({
        where: () => ({
          limit: () => Promise.resolve(resolveHandler(table)?.() ?? []),
        }),
      }),
    };
  }) as any);
}

describe("Task 3: Chat Message Persistence Suite", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let globalFetchSpy: ReturnType<typeof spyOn> | null = null;
  let selectSpy: ReturnType<typeof spyOn> | null = null;
  let insertSpy: ReturnType<typeof spyOn> | null = null;
  let updateSpy: ReturnType<typeof spyOn> | null = null;
  let txSpy: ReturnType<typeof spyOn>;
  let streamTextSpy: ReturnType<typeof spyOn> | null = null;
  let vectorSearchSpy: ReturnType<typeof spyOn> | null = null;

  let capturedInserts: { table: unknown; values: Record<string, unknown> }[];
  let capturedUpdates: { table: unknown; set: Record<string, unknown> }[];

  const fakeChunks = [
    {
      id: "chunk-1",
      chunk_type: "code",
      file_path: "src/math.ts",
      chunk_text: "export function add(a: number, b: number) { return a + b; }",
      similarity: 0.98,
      metadata: { start_line: 10, end_line: 20 },
    },
    {
      id: "chunk-2",
      chunk_type: "code",
      file_path: "src/math.ts",
      chunk_text: "export function multiply(a: number, b: number) { return a * b; }",
      similarity: 0.91,
      metadata: { start_line: 30 },
    },
  ];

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
    capturedInserts = [];
    capturedUpdates = [];
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    txSpy.mockRestore();
    selectSpy?.mockRestore();
    insertSpy?.mockRestore();
    updateSpy?.mockRestore();
    streamTextSpy?.mockRestore();
    vectorSearchSpy?.mockRestore();
    if (globalFetchSpy) globalFetchSpy.mockRestore();
    selectSpy = null;
    insertSpy = null;
    updateSpy = null;
    streamTextSpy = null;
    vectorSearchSpy = null;
    globalFetchSpy = null;
  });

  function spyCapturingDb() {
    selectSpy = createSelectMock("contributor", {
      repo: () => [
        {
          id: testRepoId,
          orgId: testOrgId,
          fullName: "acme/devorbit-engine",
          isActive: true,
          ingestionStatus: "completed",
        },
      ],
      session: () => [makeSession()],
    });
    insertSpy = spyOn(dbClient, "insert").mockImplementation(((table?: unknown) => ({
      values: (vals: Record<string, unknown>) => {
        capturedInserts.push({ table, values: vals });
        return { returning: () => Promise.resolve([{ id: "run_chat_123" }]) };
      },
    })) as any);
    updateSpy = spyOn(dbClient, "update").mockImplementation(((table?: unknown) => ({
      set: (vals: Record<string, unknown>) => {
        capturedUpdates.push({ table, set: vals });
        return { where: () => Promise.resolve([]) };
      },
    })) as any);
    vectorSearchSpy = spyOn(vectorSearchModule, "findRelevantCode").mockResolvedValue(
      fakeChunks as any
    );
    streamTextSpy = spyOn(aiModule, "streamText").mockImplementation(((args: any) => {
      (streamTextSpy as any).capturedArgs = args;
      return {
        toDataStreamResponse: () =>
          new Response('0:"answer"\n', {
            status: 200,
            headers: { "content-type": "text/plain; charset=utf-8" },
          }),
      } as any;
    }) as any);
  }

  async function postChat(body: Record<string, unknown>) {
    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    return chatPost(req, {
      params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
    });
  }

  function capturedStreamArgs(): any {
    return (streamTextSpy as any)?.capturedArgs;
  }

  function messageInserts() {
    return capturedInserts.filter((c) => c.table === chatMessages);
  }

  it("returns 400 when sessionId is missing from the request body", async () => {
    spyCapturingDb();

    const res = await postChat({
      messages: [{ role: "user", content: "Hello brain" }],
    });

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe("Validation failed");
    expect(capturedStreamArgs()).toBeUndefined();
    expect(messageInserts()).toHaveLength(0);
  });

  it("returns 404 and skips streaming when session is unknown or foreign", async () => {
    selectSpy = createSelectMock("contributor", {
      repo: () => [
        {
          id: testRepoId,
          orgId: testOrgId,
          fullName: "acme/devorbit-engine",
          isActive: true,
          ingestionStatus: "completed",
        },
      ],
      session: () => [],
    });
    insertSpy = spyOn(dbClient, "insert").mockImplementation((() => ({
      values: () => ({ returning: () => Promise.resolve([{ id: "run_x" }]) }),
    })) as any as never);
    streamTextSpy = spyOn(aiModule, "streamText").mockImplementation((() => {
      throw new Error("streamText must not be called");
    }) as any);

    const res = await postChat({
      sessionId: testSessionId,
      messages: [{ role: "user", content: "Hello brain" }],
    });

    expect(res.status).toBe(404);
    const data = await res.json();
    expect(data.error).toContain("session not found");
    expect(messageInserts()).toHaveLength(0);
  });

  it("persists exactly one user message before streaming: the LAST user message only", async () => {
    spyCapturingDb();

    const res = await postChat({
      sessionId: testSessionId,
      messages: [
        { role: "user", content: "first question" },
        { role: "assistant", content: "prior answer" },
        { role: "user", content: "second question" },
      ],
    });

    expect(res.status).toBe(200);
    const inserts = messageInserts();
    expect(inserts).toHaveLength(1);
    expect(inserts[0].values).toEqual({
      sessionId: testSessionId,
      role: "user",
      content: "second question",
    });
  });

  it("onFinish inserts the assistant reply with contextUsed and updates session updatedAt", async () => {
    spyCapturingDb();

    const res = await postChat({
      sessionId: testSessionId,
      messages: [{ role: "user", content: "How does add work?" }],
    });
    expect(res.status).toBe(200);

    const args = capturedStreamArgs();
    expect(args.onFinish).toBeDefined();
    await args.onFinish({ text: "The add function sums two numbers." });

    const assistantInserts = messageInserts().filter((c) => c.values.role === "assistant");
    expect(assistantInserts).toHaveLength(1);
    expect(assistantInserts[0].values).toEqual({
      sessionId: testSessionId,
      role: "assistant",
      content: "The add function sums two numbers.",
      contextUsed: ["src/math.ts:10-20", "src/math.ts:30"],
    });

    const sessionUpdates = capturedUpdates.filter((u) => u.table === chatSessions);
    expect(sessionUpdates).toHaveLength(1);
    expect(sessionUpdates[0].set.updatedAt).toBeInstanceOf(Date);
  });

  it("auto-titles from first line of last user message when title is still the default", async () => {
    spyCapturingDb();

    const res = await postChat({
      sessionId: testSessionId,
      messages: [
        { role: "user", content: "first question" },
        { role: "assistant", content: "prior answer" },
        {
          role: "user",
          content: "What does the add function do?\nsecond line ignored",
        },
      ],
    });
    expect(res.status).toBe(200);
    await capturedStreamArgs().onFinish({ text: "It sums numbers." });

    const sessionUpdates = capturedUpdates.filter((u) => u.table === chatSessions);
    expect(sessionUpdates[0].set.title).toBe("What does the add function do?");
  });

  it("truncates titles longer than 60 chars to 57 chars plus ellipsis", async () => {
    spyCapturingDb();

    const longLine = "Explaining the very intricate behavior of this function".repeat(2);
    const res = await postChat({
      sessionId: testSessionId,
      messages: [{ role: "user", content: `${longLine}\nmore` }],
    });
    expect(res.status).toBe(200);
    await capturedStreamArgs().onFinish({ text: "ok" });

    const sessionUpdates = capturedUpdates.filter((u) => u.table === chatSessions);
    const expectedTitle = `${longLine.slice(0, 57)}...`;
    expect(sessionUpdates[0].set.title).toBe(expectedTitle);
    expect((sessionUpdates[0].set.title as string).length).toBe(60);
  });

  it("does not overwrite a custom session title", async () => {
    selectSpy = createSelectMock("contributor", {
      repo: () => [
        {
          id: testRepoId,
          orgId: testOrgId,
          fullName: "acme/devorbit-engine",
          isActive: true,
          ingestionStatus: "completed",
        },
      ],
      session: () => [makeSession({ title: "My Custom Chat" })],
    });
    insertSpy = spyOn(dbClient, "insert").mockImplementation(((table?: unknown) => ({
      values: (vals: Record<string, unknown>) => {
        capturedInserts.push({ table, values: vals });
        return { returning: () => Promise.resolve([{ id: "run_chat_123" }]) };
      },
    })) as any);
    updateSpy = spyOn(dbClient, "update").mockImplementation(((table?: unknown) => ({
      set: (vals: Record<string, unknown>) => {
        capturedUpdates.push({ table, set: vals });
        return { where: () => Promise.resolve([]) };
      },
    })) as any);
    vectorSearchSpy = spyOn(vectorSearchModule, "findRelevantCode").mockResolvedValue(
      fakeChunks as any
    );
    streamTextSpy = spyOn(aiModule, "streamText").mockImplementation(((args: any) => {
      (streamTextSpy as any).capturedArgs = args;
      return {
        toDataStreamResponse: () => new Response('0:"answer"\n', { status: 200 }),
      } as any;
    }) as any);

    const res = await postChat({
      sessionId: testSessionId,
      messages: [{ role: "user", content: "Hello again" }],
    });
    expect(res.status).toBe(200);
    await capturedStreamArgs().onFinish({ text: "Hi!" });

    const sessionUpdates = capturedUpdates.filter((u) => u.table === chatSessions);
    expect(sessionUpdates).toHaveLength(1);
    expect(sessionUpdates[0].set.title).toBeUndefined();
    expect(sessionUpdates[0].set.updatedAt).toBeInstanceOf(Date);
  });

  it("never rejects the stream when persistence fails inside onFinish", async () => {
    spyCapturingDb();
    updateSpy!.mockImplementation((() => ({
      set: () => {
        throw new Error("db write exploded");
      },
    })) as any as never);

    const res = await postChat({
      sessionId: testSessionId,
      messages: [{ role: "user", content: "Hello brain" }],
    });
    expect(res.status).toBe(200);

    let caught: unknown = null;
    try {
      await capturedStreamArgs().onFinish({ text: "answer despite failure" });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeNull();

    const sessionUpdates = capturedUpdates.filter((u) => u.table === chatSessions);
    expect(sessionUpdates).toHaveLength(0);
  });
});
