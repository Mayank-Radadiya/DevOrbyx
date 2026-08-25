import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import crypto from "crypto";
import { NextRequest } from "next/server";
import { POST as syncPost } from "../src/app/api/v1/orgs/[orgId]/repos/[repoId]/sync/route";
import { GET as listReposGet } from "../src/app/api/v1/orgs/[orgId]/repos/route";
import { hashApiKey } from "../src/lib/api-auth";
import { setTemporalClient } from "../src/lib/temporal";
import { db } from "@/db";

const testOrgId = "b3333333-3333-3333-3333-333333333333";
const testRepoId = "c3333333-3333-3333-3333-333333333333";

/** Count only ingestion workflows — audit streaming may add unrelated starts. */
function ingestionStartCount(workflows: Array<{ opts?: Record<string, unknown> }>): number {
  return workflows.filter((w) => String(w.opts?.workflowId || "").startsWith("repo-ingest-"))
    .length;
}

function makeKeyRecord(scopes: string[], overrides: Record<string, unknown> = {}) {
  const rawKey = `do_org_${crypto.randomBytes(32).toString("hex")}`;
  return {
    rawKey,
    record: {
      id: "k3333333-3333-3333-3333-333333333333",
      orgId: testOrgId,
      name: "Scope Test Key",
      keyHash: hashApiKey(rawKey),
      prefix: rawKey.slice(0, 16),
      scopes,
      createdBy: null,
      expiresAt: null,
      lastUsedAt: null,
      createdAt: new Date(),
      ...overrides,
    },
  };
}

function makeRepoRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: testRepoId,
    orgId: testOrgId,
    fullName: "acme/scope-target",
    defaultBranch: "main",
    isActive: true,
    ingestionStatus: "ready",
    ...overrides,
  };
}

/**
 * First select (bare) = org_api_keys lookup from verifyOrgApiKey.
 * Second select (with fields) = repo lookup from the sync route.
 */
function spyOnSelect(keyRecord: unknown, repoRecord: unknown) {
  return spyOn(db, "select").mockImplementation(((fields?: Record<string, unknown>) => {
    if (!fields) {
      return {
        from: () => ({
          where: () => ({
            limit: async () => [keyRecord],
          }),
        }),
      };
    }
    return {
      from: () => ({
        where: () => ({
          limit: async () => (repoRecord ? [repoRecord] : []),
        }),
      }),
    };
  }) as never);
}

function spyOnUpdate() {
  return spyOn(db, "update").mockImplementation((() => ({
    set: () => ({
      where: () => ({
        catch: () => {},
      }),
    }),
  })) as never);
}

describe("Task 128: Public API Scope Enforcement (POST /api/v1/.../repos/[repoId]/sync)", () => {
  let startedWorkflows: Array<{ name: string; opts: Record<string, unknown> }>;

  beforeEach(() => {
    startedWorkflows = [];
    const mockClient = {
      workflow: {
        start: async (name: string, opts: Record<string, unknown>) => {
          startedWorkflows.push({ name, opts });
          return { workflowId: opts.workflowId };
        },
        getHandle: async (wid: string) => ({ workflowId: wid }),
      },
    } as never;
    setTemporalClient(mockClient);
  });

  afterEach(() => {
    setTemporalClient(null);
  });

  it("The API Key Scope Enforcement Test: a read:repos-only key is 403 Forbidden and NO sync is triggered", async () => {
    const { rawKey, record } = makeKeyRecord(["read:repos"]);

    const selectSpy = spyOnSelect(record, makeRepoRecord());
    const updateSpy = spyOnUpdate();

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/v1/orgs/${testOrgId}/repos/${testRepoId}/sync`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${rawKey}` },
        }
      );

      const res = await syncPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      // Strict scope enforcement
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("Insufficient scope");

      // The sync workflow must NOT have been triggered
      expect(ingestionStartCount(startedWorkflows)).toBe(0);
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("a write:repos key triggers the sync workflow and returns 202 with workflowId", async () => {
    const { rawKey, record } = makeKeyRecord(["write:repos"]);
    const repoRecord = makeRepoRecord();

    const selectSpy = spyOnSelect(record, repoRecord);
    const updateSpy = spyOnUpdate();

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/v1/orgs/${testOrgId}/repos/${testRepoId}/sync`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${rawKey}` },
        }
      );

      const res = await syncPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(202);
      const data = await res.json();
      expect(data.workflowId).toBe(`repo-ingest-${testRepoId}`);
      expect(data.status).toBe("indexing");

      expect(ingestionStartCount(startedWorkflows)).toBe(1);
      // M2M context: API keys never act as a user (snake_case in Temporal payload)
      const ingestion = startedWorkflows.find((w) =>
        String(w.opts?.workflowId || "").startsWith("repo-ingest-")
      );
      // M2M context: API keys never act as a user (snake_case in Temporal payload)
      expect(JSON.stringify(ingestion?.opts)).toContain('"triggered_by_user_id":null');
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("returns 409 Conflict when the repository is already indexing", async () => {
    const { rawKey, record } = makeKeyRecord(["write:repos"]);
    const indexingRepo = makeRepoRecord({ ingestionStatus: "indexing" });

    const selectSpy = spyOnSelect(record, indexingRepo);
    const updateSpy = spyOnUpdate();

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/v1/orgs/${testOrgId}/repos/${testRepoId}/sync`,
        { method: "POST", headers: { authorization: `Bearer ${rawKey}` } }
      );

      const res = await syncPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(409);
      expect(ingestionStartCount(startedWorkflows)).toBe(0);
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("returns 404 when the repo belongs to another organization", async () => {
    const { rawKey, record } = makeKeyRecord(["write:repos"]);

    // Key lookup succeeds; repo lookup returns empty (foreign tenant)
    const selectSpy = spyOn(db, "select").mockImplementation(((
      fields?: Record<string, unknown>
    ) => {
      if (!fields) {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [record],
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      };
    }) as never);
    const updateSpy = spyOnUpdate();

    try {
      const foreignRepoId = "c9999999-9999-9999-9999-999999999999";
      const req = new NextRequest(
        `http://localhost:3000/api/v1/orgs/${testOrgId}/repos/${foreignRepoId}/sync`,
        { method: "POST", headers: { authorization: `Bearer ${rawKey}` } }
      );

      const res = await syncPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: foreignRepoId }),
      });

      expect(res.status).toBe(404);
      expect(ingestionStartCount(startedWorkflows)).toBe(0);
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });
});

describe("Task 128: GET /api/v1/orgs/[orgId]/repos (read:repos)", () => {
  it("returns the org's repositories for a valid read-scoped key", async () => {
    const { rawKey, record } = makeKeyRecord(["read:repos"]);
    const rows = [makeRepoRecord(), makeRepoRecord({ id: "c4444444-4444-4444-4444-444444444444" })];

    const selectSpy = spyOn(db, "select").mockImplementation(((
      fields?: Record<string, unknown>
    ) => {
      if (!fields) {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [record],
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => ({
            orderBy: async () => rows,
          }),
        }),
      };
    }) as never);
    const updateSpy = spyOnUpdate();

    try {
      const req = new NextRequest(`http://localhost:3000/api/v1/orgs/${testOrgId}/repos`, {
        method: "GET",
        headers: { authorization: `Bearer ${rawKey}` },
      });

      const res = await listReposGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data.data)).toBe(true);
      expect(data.data.length).toBe(2);
      // Safe projection only — no internal secrets leaked
      expect(Object.keys(data.data[0])).not.toContain("keyHash");
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });
});
