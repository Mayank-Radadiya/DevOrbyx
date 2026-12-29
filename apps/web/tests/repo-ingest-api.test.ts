import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  POST as ingestRepoPost,
  dispatchRepoIngestion,
} from "../src/app/api/repos/[repoId]/ingest/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import * as temporalModule from "../src/lib/temporal";
import { useEmptyIpAllowlist } from "./setup/ip-allowlist";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";

const mockAuthUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  name: "octodev",
  githubUsername: "octodev",
  avatarUrl: "https://github.com/octodev.png",
  githubId: "98765432",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_ingest_test_123",
  userId: testUserId,
  token: "valid_ingest_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Ingest-Tester/1.0",
};

describe("Task 172: Repository Ingestion Trigger API (POST /api/repos/:repoId/ingest)", () => {
  useEmptyIpAllowlist(testOrgId);

  let getSessionSpy: ReturnType<typeof spyOn>;
  let startWorkflowSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    startWorkflowSpy = spyOn(temporalModule, "startRepositoryIngestionWorkflow").mockResolvedValue({
      workflowId: `ingest-${testRepoId}-test`,
      firstExecutionRunId: "run_test_123",
    } as any);
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    startWorkflowSpy.mockRestore();
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/ingest`, {
      method: "POST",
    });

    const res = await ingestRepoPost(req, {
      params: Promise.resolve({ repoId: testRepoId }),
    });

    expect(res.status).toBe(401);
  });

  it("returns 400 Bad Request if repoId is invalid UUID", async () => {
    const req = new NextRequest("http://localhost:3000/api/repos/invalid-id/ingest", {
      method: "POST",
    });

    const res = await ingestRepoPost(req, {
      params: Promise.resolve({ repoId: "invalid-id" }),
    });

    // withRole will fail to resolve orgId from invalid repoId UUID or route validation rejects
    expect([400, 403]).toContain(res.status);
  });

  it("returns 403 Forbidden if user is only a contributor/viewer", async () => {
    // Mock db lookup for repo org resolution and membership with viewer role
    const selectSpy = spyOn(db, "select").mockImplementation((() => {
      const chain: any = {
        from: () => chain,
        innerJoin: () => chain,
        where: () => chain,
        limit: async () => [{ orgId: testOrgId, role: "viewer" }],
      };
      return chain;
    }) as any);

    const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/ingest`, {
      method: "POST",
    });

    const res = await ingestRepoPost(req, {
      params: Promise.resolve({ repoId: testRepoId }),
    });

    expect(res.status).toBe(403);
    selectSpy.mockRestore();
  });

  it("successfully sets status to pending and triggers Temporal workflow for maintainers", async () => {
    let repoUpdatedStatus = "";

    // Mock db.select for:
    // 1. withRole repo org resolution: returns orgId
    // 2. withRole membership role: returns 'maintainer'
    // 3. dispatchRepoIngestion repo query: returns repo
    // 4. dispatchRepoIngestion org query: returns githubInstallationId
    const selectSpy = spyOn(db, "select").mockImplementation((() => {
      const chain: any = {
        from: () => chain,
        innerJoin: () => chain,
        where: () => chain,
        limit: async () => [
          {
            id: testRepoId,
            orgId: testOrgId,
            role: "maintainer",
            fullName: "acme/test-repo",
            defaultBranch: "main",
            isActive: true,
            githubInstallationId: "987654",
          },
        ],
      };
      return chain;
    }) as any);

    const updateSpy = spyOn(db, "update").mockImplementation((() => {
      const chain: any = {
        set: (vals: any) => {
          if (vals.ingestionStatus) {
            repoUpdatedStatus = vals.ingestionStatus;
          }
          return chain;
        },
        where: () => Promise.resolve([{ id: testRepoId }]),
      };
      return chain;
    }) as any);

    const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/ingest`, {
      method: "POST",
    });

    const res = await ingestRepoPost(req, {
      params: Promise.resolve({ repoId: testRepoId }),
    });

    expect(res.status).toBe(202);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.status).toBe("pending");
    expect(data.repoId).toBe(testRepoId);
    expect(repoUpdatedStatus).toBe("pending");
    expect(startWorkflowSpy).toHaveBeenCalled();

    selectSpy.mockRestore();
    updateSpy.mockRestore();
  });

  it("dispatchRepoIngestion correctly starts Temporal workflow with expected parameters", async () => {
    let repoUpdatedStatus = "";

    const selectSpy = spyOn(db, "select").mockImplementation((() => {
      const chain: any = {
        from: () => chain,
        where: () => chain,
        limit: async () => [
          {
            id: testRepoId,
            orgId: testOrgId,
            fullName: "acme/test-repo",
            defaultBranch: "develop",
            isActive: true,
            githubInstallationId: "12345",
          },
        ],
      };
      return chain;
    }) as any);

    const updateSpy = spyOn(db, "update").mockImplementation((() => {
      const chain: any = {
        set: (vals: any) => {
          if (vals.ingestionStatus) repoUpdatedStatus = vals.ingestionStatus;
          return chain;
        },
        where: () => Promise.resolve([{ id: testRepoId }]),
      };
      return chain;
    }) as any);

    const result = await dispatchRepoIngestion({
      repoId: testRepoId,
      orgId: testOrgId,
      userId: testUserId,
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe("pending");
    expect(repoUpdatedStatus).toBe("pending");
    expect(startWorkflowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        repoId: testRepoId,
        orgId: testOrgId,
        repoFullName: "acme/test-repo",
        defaultBranch: "develop",
        installationId: 12345,
        triggeredByUserId: testUserId,
      })
    );

    selectSpy.mockRestore();
    updateSpy.mockRestore();
  });
});
