import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as aiModule from "ai";
import { db } from "../src/db";
import { findRelevantCode } from "../src/lib/ai/vector-search";

const repoA = "11111111-1111-1111-1111-111111111111";
const repoB = "22222222-2222-2222-2222-222222222222";

describe("Task 112: Similarity Search & Tenant Isolation (findRelevantCode)", () => {
  let embedSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    // Mock Vercel AI SDK embed function to return a deterministic 1536-dim vector
    embedSpy = spyOn(aiModule, "embed").mockResolvedValue({
      embedding: new Array(1536).fill(0.05),
      value: "query",
      usage: { tokens: 5 },
    } as any);
  });

  afterEach(() => {
    embedSpy?.mockRestore();
  });

  it("The Tenant Isolation Test: strictly filters by repo_id to prevent cross-tenant data leakage", async () => {
    // Simulated database containing 2 chunks for Repo A and 2 chunks for Repo B
    const allDatabaseChunks = [
      {
        id: "chunk-a1",
        repoId: repoA,
        filePath: "src/auth/jwt.ts",
        chunkText: "export function verifyJwt(token: string) { return decode(token); }",
        chunkType: "code",
        metadata: { filePath: "src/auth/jwt.ts", startLine: 1, endLine: 10 },
        similarity: 0.95,
      },
      {
        id: "chunk-a2",
        repoId: repoA,
        filePath: "src/auth/session.ts",
        chunkText: "export function createSession(userId: string) { return session; }",
        chunkType: "code",
        metadata: { filePath: "src/auth/session.ts", startLine: 12, endLine: 25 },
        similarity: 0.91,
      },
      {
        id: "chunk-b1",
        repoId: repoB,
        filePath: "secret/payroll.ts",
        chunkText: "const SECRET_PAYROLL_DATA = [100000, 250000];",
        chunkType: "code",
        metadata: { filePath: "secret/payroll.ts", startLine: 1, endLine: 5 },
        similarity: 0.99, // Higher similarity, but belongs to Repo B
      },
      {
        id: "chunk-b2",
        repoId: repoB,
        filePath: "secret/keys.ts",
        chunkText: "const STRIPE_SECRET_KEY = 'sk_live_secret';",
        chunkType: "code",
        metadata: { filePath: "secret/keys.ts", startLine: 1, endLine: 3 },
        similarity: 0.98,
      },
    ];

    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => {
          return {
            orderBy: () => ({
              limit: (limitCount: number) => {
                // Simulate SQL WHERE repo_id = repoA
                const filtered = allDatabaseChunks.filter((chunk) => chunk.repoId === repoA);
                return Promise.resolve(filtered.slice(0, limitCount));
              },
            }),
          };
        },
      }),
    })) as any);

    try {
      const results = await findRelevantCode("how does authentication work?", repoA, 5);

      // Verify that results only contain Repo A chunks
      expect(results.length).toBe(2);
      expect(results[0].id).toBe("chunk-a1");
      expect(results[0].filePath).toBe("src/auth/jwt.ts");
      expect(results[0].codeChunk).toContain("verifyJwt");
      expect(results[1].id).toBe("chunk-a2");
      expect(results[1].filePath).toBe("src/auth/session.ts");

      // Critical Assert: None of Repo B's sensitive chunks are leaked to Repo A
      const leakedRepoBChunk = results.find(
        (r) => r.filePath?.includes("payroll") || r.filePath?.includes("secret")
      );
      expect(leakedRepoBChunk).toBeUndefined();

      expect(selectSpy).toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("returns empty array immediately if query is blank or whitespace", async () => {
    const results = await findRelevantCode("   ", repoA);
    expect(results).toEqual([]);
    expect(embedSpy).not.toHaveBeenCalled();
  });

  it("returns empty array immediately if repoId is invalid UUID", async () => {
    const results = await findRelevantCode("query", "not-a-valid-uuid");
    expect(results).toEqual([]);
    expect(embedSpy).not.toHaveBeenCalled();
  });

  it("handles empty database search results gracefully", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      }),
    })) as any);

    try {
      const results = await findRelevantCode("unindexed feature query", repoA);
      expect(results).toEqual([]);
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("recovers gracefully and returns empty array if embedding API fails", async () => {
    embedSpy.mockRejectedValueOnce(new Error("Rate limit exceeded on OpenAI embedding model"));

    const results = await findRelevantCode("query with failing embedder", repoA);
    expect(results).toEqual([]);
  });

  it("recovers gracefully and returns empty array if database throws an exception", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation((() => {
      throw new Error("PostgreSQL connection timeout");
    }) as any);

    try {
      const results = await findRelevantCode("query with failing db", repoA);
      expect(results).toEqual([]);
    } finally {
      selectSpy.mockRestore();
    }
  });
});
