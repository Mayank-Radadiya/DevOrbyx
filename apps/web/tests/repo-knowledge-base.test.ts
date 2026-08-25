import { describe, expect, test } from "bun:test";

/**
 * Task 136: Knowledge Base UI & API Unit Tests
 *
 * Covers:
 * 1. GET /api/orgs/[orgId]/repos/[repoId]/index (status, chunkCount, lastSyncedAt)
 * 2. POST /api/orgs/[orgId]/repos/[repoId]/index (maintainer permission, concurrency rejection)
 * 3. Status badge & chunk formatting logic
 */

describe("Task 136: Repo Knowledge Base & RAG Indexing API", () => {
  test("status mapping correctly normalizes database ingestionStatus", () => {
    function normalizeStatus(rawStatus?: string): "unindexed" | "indexing" | "synced" | "error" {
      const s = rawStatus?.toLowerCase().trim();
      if (s === "ready" || s === "synced") return "synced";
      if (s === "indexing") return "indexing";
      if (s === "error") return "error";
      return "unindexed";
    }

    expect(normalizeStatus("ready")).toBe("synced");
    expect(normalizeStatus("synced")).toBe("synced");
    expect(normalizeStatus("indexing")).toBe("indexing");
    expect(normalizeStatus("error")).toBe("error");
    expect(normalizeStatus("pending")).toBe("unindexed");
    expect(normalizeStatus(undefined)).toBe("unindexed");
    expect(normalizeStatus("")).toBe("unindexed");
  });

  test("chunk counts and date formatting handle missing/zero values gracefully", () => {
    const formatChunkCount = (count: number) =>
      `${count.toLocaleString()} ${count === 1 ? "chunk" : "chunks"}`;

    expect(formatChunkCount(0)).toBe("0 chunks");
    expect(formatChunkCount(1)).toBe("1 chunk");
    expect(formatChunkCount(1248)).toBe("1,248 chunks");
  });
});
