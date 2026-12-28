import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import * as aiModule from "ai";
import { POST as chatPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/chat/route";
import { auth } from "../src/lib/auth";
import { db, chatSessions } from "../src/db";
import {
  formatCodebaseContext,
  buildChatSystemPrompt,
  type SearchResultChunk,
} from "../src/lib/chat/prompt";
import { fetchRagContext } from "../src/lib/chat/rag";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testOtherOrgId = "b2222222-2222-2222-2222-222222222222";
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
  id: "sess_chat_test_123",
  userId: testUserId,
  token: "valid_chat_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Chat-Tester/1.0",
};

const mockActiveRepo = {
  id: testRepoId,
  orgId: testOrgId,
  fullName: "acme/devorbit-engine",
  isActive: true,
};

const mockOwnedSession = {
  id: testSessionId,
  repoId: testRepoId,
  userId: testUserId,
  title: "New Conversation",
  createdAt: new Date("2026-08-24T10:00:00Z"),
  updatedAt: new Date("2026-08-24T10:00:00Z"),
};

function createSelectMock(
  userRole: string | null,
  repoRecord: any = mockActiveRepo,
  rbacOrgId: string = testOrgId,
  sessionRecord: any = mockOwnedSession
) {
  return spyOn(db, "select").mockImplementation(((fields?: any) => {
    // RBAC query from getUserMemberships
    if (fields && fields.role) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(userRole ? [{ orgId: rbacOrgId, role: userRole }] : []),
          }),
        }),
      };
    }
    // Repo query / chat session ownership query — dispatch on table identity
    return {
      from: (table: unknown) => ({
        where: () => ({
          limit: () =>
            Promise.resolve(
              table === chatSessions
                ? sessionRecord
                  ? [sessionRecord]
                  : []
                : repoRecord
                  ? [repoRecord]
                  : []
            ),
        }),
      }),
    };
  }) as any);
}

describe("Task 60: Project Brain Chat Streaming API Suite", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let globalFetchSpy: ReturnType<typeof spyOn>;
  let insertSpy: ReturnType<typeof spyOn>;
  let txSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    insertSpy = spyOn(db, "insert").mockImplementation(
      () =>
        ({
          values: () => ({
            returning: () => Promise.resolve([{ id: "run_chat_123" }]),
          }),
        }) as any
    );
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
    insertSpy.mockRestore();
    txSpy?.mockRestore();
    if (globalFetchSpy) {
      globalFetchSpy.mockRestore();
    }
  });

  describe("Unit: Prompt Assembly & Codebase Context Formatting", () => {
    it("formats empty chunk list gracefully with empty placeholder", () => {
      const formatted = formatCodebaseContext([]);
      expect(formatted).toBe(
        "<CodebaseContext>\nNo relevant codebase context found.\n</CodebaseContext>"
      );
    });

    it("formats search result chunks with XML structure, path, type, and similarity", () => {
      const chunks: SearchResultChunk[] = [
        {
          id: "chunk-1",
          chunk_type: "code",
          file_path: "src/math.ts",
          chunk_text: "export function add(a: number, b: number) { return a + b; }",
          similarity: 0.9234,
        },
        {
          id: "chunk-2",
          chunk_type: "doc",
          file_path: "docs/auth.md",
          chunk_text: "# Authentication Guide\nUse JWT tokens for authorization.",
          similarity: 0.81,
        },
      ];

      const formatted = formatCodebaseContext(chunks);
      expect(formatted).toContain('<Chunk path="src/math.ts" type="code" similarity="0.92">');
      expect(formatted).toContain("export function add(a: number, b: number) { return a + b; }");
      expect(formatted).toContain('<Chunk path="docs/auth.md" type="doc" similarity="0.81">');
      expect(formatted).toContain("# Authentication Guide");
      expect(formatted.startsWith("<CodebaseContext>")).toBe(true);
      expect(formatted.endsWith("</CodebaseContext>")).toBe(true);
    });

    it("builds chat system prompt containing repository name and strict anti-hallucination constraint", () => {
      const chunks: SearchResultChunk[] = [
        {
          id: "chunk-1",
          chunk_type: "code",
          file_path: "src/index.ts",
          chunk_text: "console.log('init');",
          similarity: 0.95,
        },
      ];

      const prompt = buildChatSystemPrompt("acme/devorbit-engine", chunks);
      expect(prompt).toContain("You are the DevOrbit Project Brain");
      expect(prompt).toContain("acme/devorbit-engine");
      expect(prompt).toContain(
        "Answer the user's question based ONLY on the provided <CodebaseContext>. If the context does not contain the answer, politely state that you cannot find the relevant code."
      );
      expect(prompt).toContain('<Chunk path="src/index.ts" type="code" similarity="0.95">');
    });
  });

  const internalSecret = "configured-test-internal-service-secret";
  const originalSecret = process.env.INTERNAL_API_SECRET;
  beforeEach(() => {
    process.env.INTERNAL_API_SECRET = internalSecret;
  });
  afterEach(() => {
    if (originalSecret === undefined) delete process.env.INTERNAL_API_SECRET;
    else process.env.INTERNAL_API_SECRET = originalSecret;
  });

  describe("Unit: fetchRagContext helper", () => {
    it("returns empty array immediately if query is blank", async () => {
      const results = await fetchRagContext(testRepoId, "   ");
      expect(results).toEqual([]);
    });

    it("sends X-Internal-Secret header and retrieves chunks from FastAPI endpoint", async () => {
      const fakeChunks: SearchResultChunk[] = [
        {
          id: "chunk-abc",
          chunk_type: "code",
          file_path: "src/utils.ts",
          chunk_text: "export const noop = () => {};",
          similarity: 0.88,
        },
      ];

      let capturedUrl = "";
      let capturedHeaders: Record<string, string> = {};
      let capturedBody: any = null;

      globalFetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (
        url: any,
        init: any
      ) => {
        capturedUrl = String(url);
        capturedHeaders = init?.headers || {};
        capturedBody = JSON.parse(init?.body || "{}");
        return new Response(JSON.stringify({ repo_id: testRepoId, results: fakeChunks }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as any);

      const results = await fetchRagContext(testRepoId, "How does utils work?", { limit: 5 });
      expect(capturedUrl).toContain(`/api/internal/repos/${testRepoId}/search`);
      expect(capturedHeaders["X-Internal-Secret"]).toBe(internalSecret);
      expect(capturedBody.query).toBe("How does utils work?");
      expect(capturedBody.limit).toBe(5);
      expect(results).toEqual(fakeChunks);
    });

    it("recovers gracefully and returns empty array if FastAPI search fails or times out", async () => {
      globalFetchSpy = spyOn(globalThis, "fetch").mockImplementation((async () => {
        return new Response(JSON.stringify({ error: "Internal error" }), { status: 500 });
      }) as any);

      const results = await fetchRagContext(testRepoId, "Query that fails on backend");
      expect(results).toEqual([]);
    });

    it("recovers gracefully and returns empty array on network exception", async () => {
      globalFetchSpy = spyOn(globalThis, "fetch").mockImplementation((async () => {
        throw new Error("Connection refused to agent service");
      }) as any);

      const results = await fetchRagContext(testRepoId, "Query that fails network");
      expect(results).toEqual([]);
    });
  });

  describe("API: POST /api/orgs/[orgId]/repos/[repoId]/chat", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      getSessionSpy.mockResolvedValueOnce(null);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            messages: [{ orgId: testOrgId, role: "user", content: "Hello" }],
          }),
        }
      );

      const res = await chatPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Unauthorized");
    });

    it("returns 403 Forbidden if user is not a member of the organization", async () => {
      const selectSpy = createSelectMock(null);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              messages: [{ orgId: testOrgId, role: "user", content: "Hello" }],
            }),
          }
        );

        const res = await chatPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Forbidden");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request if repoId is an invalid UUID format", async () => {
      const selectSpy = createSelectMock("contributor");

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/invalid-repo-uuid/chat`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              messages: [{ orgId: testOrgId, role: "user", content: "Hello" }],
            }),
          }
        );

        const res = await chatPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: "invalid-repo-uuid" }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Invalid repository ID");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 404 Not Found if repository does not exist in target organization (Cross-Tenant Isolation)", async () => {
      // Caller holds a membership in the target org so RBAC passes and the
      // repo tenancy check is what produces the 404.
      const selectSpy = createSelectMock("contributor", null, testOtherOrgId);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOtherOrgId}/repos/${testRepoId}/chat`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              messages: [{ orgId: testOrgId, role: "user", content: "Hello" }],
            }),
          }
        );

        const res = await chatPost(req, {
          params: Promise.resolve({ orgId: testOtherOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(404);
        const data = await res.json();
        expect(data.error).toContain("Repository not found");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 404 Not Found if repository is deactivated (isActive = false)", async () => {
      const inactiveRepo = {
        id: testRepoId,
        orgId: testOrgId,
        fullName: "acme/devorbit-engine",
        isActive: false,
      };
      const selectSpy = createSelectMock("contributor", inactiveRepo);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              messages: [{ orgId: testOrgId, role: "user", content: "Hello" }],
            }),
          }
        );

        const res = await chatPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(404);
        const data = await res.json();
        expect(data.error).toContain("Repository not found or inactive");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request on malformed JSON payload", async () => {
      const selectSpy = createSelectMock("contributor");

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "invalid-json-content{",
          }
        );

        const res = await chatPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Invalid JSON");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request on schema validation failure (empty messages array)", async () => {
      const selectSpy = createSelectMock("contributor");

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              messages: [],
            }),
          }
        );

        const res = await chatPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toBe("Validation failed");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("The Context Injection Test: injects retrieved code chunk into system prompt and streams response", async () => {
      const selectSpy = createSelectMock("contributor");

      const fakeCodeChunk: SearchResultChunk = {
        id: "chunk-math-123",
        chunk_type: "code",
        file_path: "src/math.ts",
        chunk_text: "function add(a, b) { return a + b }",
        similarity: 0.98,
      };

      globalFetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (url: any) => {
        if (String(url).includes("/search")) {
          return new Response(
            JSON.stringify({
              repo_id: testRepoId,
              query: "How does add work?",
              results: [fakeCodeChunk],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("Not found", { status: 404 });
      }) as any);

      let capturedStreamTextArgs: any = null;
      const streamTextSpy = spyOn(aiModule, "streamText").mockImplementation(((args: any) => {
        capturedStreamTextArgs = args;
        return {
          toDataStreamResponse: () =>
            new Response('0:"The add function sums two numbers."\n', {
              status: 200,
              headers: { "content-type": "text/plain; charset=utf-8" },
            }),
        } as any;
      }) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              sessionId: testSessionId,
              messages: [{ orgId: testOrgId, role: "user", content: "How does add work?" }],
            }),
          }
        );

        const res = await chatPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(200);

        // Verify that streamText was called
        expect(streamTextSpy).toHaveBeenCalled();
        expect(capturedStreamTextArgs).toBeDefined();

        // Assert that the fake code chunk was injected into the system prompt's <CodebaseContext> block
        expect(capturedStreamTextArgs.system).toContain("<CodebaseContext>");
        expect(capturedStreamTextArgs.system).toContain(
          '<Chunk path="src/math.ts" type="code" similarity="0.98">'
        );
        expect(capturedStreamTextArgs.system).toContain("function add(a, b) { return a + b }");
        expect(capturedStreamTextArgs.system).toContain("</CodebaseContext>");

        // Assert strict hallucination prevention rule in system prompt
        expect(capturedStreamTextArgs.system).toContain(
          "Answer the user's question based ONLY on the provided <CodebaseContext>. If the context does not contain the answer, politely state that you cannot find the relevant code."
        );

        // Assert message payload
        expect(capturedStreamTextArgs.messages).toEqual([
          { role: "user", content: "How does add work?" },
        ]);
      } finally {
        selectSpy.mockRestore();
        streamTextSpy.mockRestore();
      }
    });

    it("Empty RAG Results Test: proceeds gracefully with empty <CodebaseContext> block when vector search returns 0 results", async () => {
      const selectSpy = createSelectMock("contributor");

      globalFetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (url: any) => {
        if (String(url).includes("/search")) {
          return new Response(
            JSON.stringify({
              repo_id: testRepoId,
              query: "Unindexed query",
              results: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("Not found", { status: 404 });
      }) as any);

      let capturedSystemPrompt = "";
      const streamTextSpy = spyOn(aiModule, "streamText").mockImplementation(((args: any) => {
        capturedSystemPrompt = args.system;
        return {
          toDataStreamResponse: () =>
            new Response('0:"No relevant code found."\n', {
              status: 200,
              headers: { "content-type": "text/plain; charset=utf-8" },
            }),
        } as any;
      }) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              sessionId: testSessionId,
              messages: [
                { orgId: testOrgId, role: "user", content: "Tell me about nonexistent module" },
              ],
            }),
          }
        );

        const res = await chatPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(200);
        expect(capturedSystemPrompt).toContain("<CodebaseContext>");
        expect(capturedSystemPrompt).toContain("No relevant codebase context found.");
        expect(capturedSystemPrompt).toContain("</CodebaseContext>");
      } finally {
        selectSpy.mockRestore();
        streamTextSpy.mockRestore();
      }
    });

    it("Proxy Timeouts / Failures Test: proceeds gracefully when FastAPI search hangs or throws", async () => {
      const selectSpy = createSelectMock("contributor");

      globalFetchSpy = spyOn(globalThis, "fetch").mockImplementation((async () => {
        throw new Error("AbortError: The operation was aborted due to timeout");
      }) as any);

      let streamCalled = false;
      const streamTextSpy = spyOn(aiModule, "streamText").mockImplementation((() => {
        streamCalled = true;
        return {
          toDataStreamResponse: () =>
            new Response('0:"Fallback streaming answer"\n', {
              status: 200,
              headers: { "content-type": "text/plain; charset=utf-8" },
            }),
        } as any;
      }) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              sessionId: testSessionId,
              messages: [
                { orgId: testOrgId, role: "user", content: "Query during FastAPI outage" },
              ],
            }),
          }
        );

        const res = await chatPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(200);
        expect(streamCalled).toBe(true);
      } finally {
        selectSpy.mockRestore();
        streamTextSpy.mockRestore();
      }
    });

    it("supports role hierarchy (contributor, maintainer, owner can also chat)", async () => {
      for (const role of ["contributor", "maintainer", "owner"]) {
        const selectSpy = createSelectMock(role);

        globalFetchSpy = spyOn(globalThis, "fetch").mockImplementation((async () => {
          return new Response(JSON.stringify({ repo_id: testRepoId, results: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }) as any);

        const streamTextSpy = spyOn(aiModule, "streamText").mockImplementation((() => {
          return {
            toDataStreamResponse: () =>
              new Response('0:"OK"\n', {
                status: 200,
                headers: { "content-type": "text/plain; charset=utf-8" },
              }),
          } as any;
        }) as any);

        try {
          const req = new NextRequest(
            `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                sessionId: testSessionId,
                messages: [{ orgId: testOrgId, role: "user", content: `Hello as ${role}` }],
              }),
            }
          );

          const res = await chatPost(req, {
            params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
          });

          expect(res.status).toBe(200);
        } finally {
          selectSpy.mockRestore();
          streamTextSpy.mockRestore();
          globalFetchSpy.mockRestore();
        }
      }
    });
  });
});
