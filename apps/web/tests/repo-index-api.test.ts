import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as indexPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/index/route";
import { startRepoIngestionWorkflow, setTemporalClient } from "../src/lib/temporal";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";

const mockAuthUser = {
  id: testUserId,
  email: "maintainer@devorbit.com",
  name: "octomaintainer",
  avatarUrl: "https://github.com/octomaintainer.png",
  githubId: "98765433",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_index_test_123",
  userId: testUserId,
  token: "valid_index_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Index-Tester/1.0",
};

function makeRepoRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: testRepoId,
    orgId: testOrgId,
    fullName: "acme/devorbit-engine",
    defaultBranch: "main",
    isActive: true,
    ingestionStatus: "ready" as const,
    ...overrides,
  };
}

function createSelectMock(userRole: string | null, repoRecord: unknown = makeRepoRecord()) {
  return spyOn(db, "select").mockImplementation(((fields?: Record<string, unknown>) => {
    // RBAC query from getUserMemberships
    if (fields && fields.role) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(userRole ? [{ orgId: testOrgId, role: userRole }] : []),
          }),
        }),
      };
    }
    // Repo query
    return {
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve(repoRecord ? [repoRecord] : []),
        }),
      }),
    };
  }) as never);
}

function buildRequest(repoId = testRepoId): NextRequest {
  return new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos/${repoId}/index`, {
    method: "POST",
  });
}

describe("Task 111: Repo Re-Index Trigger API & Temporal Starter Suite", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn> | null = null;
  let startedWorkflows: Array<{ name: string; opts: Record<string, unknown> }>;
  let getHandledIds: string[];

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    startedWorkflows = [];
    getHandledIds = [];
    const mockClient = {
      workflow: {
        start: async (name: string, opts: Record<string, unknown>) => {
          startedWorkflows.push({ name, opts });
          return { workflowId: opts.workflowId, result: async () => ({ status: "ready" }) };
        },
        getHandle: async (wid: string) => {
          getHandledIds.push(wid);
          return { workflowId: wid, result: async () => ({ status: "existing" }) };
        },
      },
    } as never;
    setTemporalClient(mockClient);
  });

  afterEach(() => {
    selectSpy?.mockRestore();
    selectSpy = null;
    getSessionSpy.mockRestore();
    setTemporalClient(null);
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    getSessionSpy.mockResolvedValueOnce(null);
    const res = await indexPost(buildRequest(), {
      params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
    });
    expect(res.status).toBe(401);
  });

  it("returns 400 Bad Request if repoId is an invalid UUID format", async () => {
    selectSpy = createSelectMock("maintainer");
    const res = await indexPost(buildRequest("invalid-repo-uuid"), {
      params: Promise.resolve({ orgId: testOrgId, repoId: "invalid-repo-uuid" }),
    });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Invalid repository ID");
  });

  it("returns 404 if repository does not belong to org or is inactive", async () => {
    selectSpy = createSelectMock("maintainer", null);
    const res = await indexPost(buildRequest(), {
      params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 404 for inactive repository", async () => {
    selectSpy = createSelectMock("maintainer", makeRepoRecord({ isActive: false }));
    const res = await indexPost(buildRequest(), {
      params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 403 for contributor role (maintainer required)", async () => {
    selectSpy = createSelectMock("contributor");
    const res = await indexPost(buildRequest(), {
      params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
    });
    expect(res.status).toBe(403);
  });

  it("returns 409 Conflict when indexing is already in progress", async () => {
    selectSpy = createSelectMock("maintainer", makeRepoRecord({ ingestionStatus: "indexing" }));
    const res = await indexPost(buildRequest(), {
      params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
    });
    expect(res.status).toBe(409);
    expect(startedWorkflows).toHaveLength(0);
  });

  it("starts RepoIngestionWorkflow and returns 202 with deterministic workflowId", async () => {
    selectSpy = createSelectMock(
      "owner",
      makeRepoRecord({
        defaultBranch: "develop",
        ingestionStatus: "error",
      })
    );

    const res = await indexPost(buildRequest(), {
      params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
    });

    expect(res.status).toBe(202);
    const data = await res.json();
    expect(data.workflowId).toBe(`repo-ingest-${testRepoId}`);
    expect(data.status).toBe("indexing");

    expect(startedWorkflows).toHaveLength(1);
    const { name, opts } = startedWorkflows[0];
    expect(name).toBe("RepoIngestionWorkflow");
    expect(opts.workflowId).toBe(`repo-ingest-${testRepoId}`);

    const [payload] = opts.args as Array<Record<string, unknown>>;
    expect(payload.repo_id).toBe(testRepoId);
    expect(payload.org_id).toBe(testOrgId);
    expect(payload.repo_full_name).toBe("acme/devorbit-engine");
    expect(payload.default_branch).toBe("develop");
    expect(payload.triggered_by_user_id).toBe(testUserId);
  });

  describe("startRepoIngestionWorkflow helper", () => {
    it("falls back to getHandle when the workflow is already running", async () => {
      // Client whose start() always raises already-started
      const conflictClient = {
        workflow: {
          start: async () => {
            const err = new Error("Workflow execution already started");
            (err as { name?: string }).name = "WorkflowExecutionAlreadyStartedError";
            throw err;
          },
          getHandle: async (wid: string) => {
            getHandledIds.push(wid);
            return { workflowId: wid };
          },
        },
      } as never;
      setTemporalClient(conflictClient);

      const handle = await startRepoIngestionWorkflow({
        repoId: testRepoId,
        orgId: testOrgId,
        repoFullName: "acme/devorbit-engine",
      });

      expect(handle.workflowId).toBe(`repo-ingest-${testRepoId}`);
      expect(getHandledIds).toEqual([`repo-ingest-${testRepoId}`]);
    });
  });
});
