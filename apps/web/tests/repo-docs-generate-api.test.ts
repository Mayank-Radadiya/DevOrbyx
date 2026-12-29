import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  POST as generateDocsPost,
  dispatchRepoDocsGeneration,
} from "../src/app/api/repos/[repoId]/docs/generate/route";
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
  id: "sess_docs_gen_test_123",
  userId: testUserId,
  token: "valid_docs_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Docs-Tester/1.0",
};

describe("Task 189: Documentation Generation Trigger API (POST /api/repos/:repoId/docs/generate)", () => {
  useEmptyIpAllowlist(testOrgId);

  let getSessionSpy: ReturnType<typeof spyOn>;
  let startWorkflowSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    startWorkflowSpy = spyOn(temporalModule, "startGenerateDocsWorkflow").mockResolvedValue({
      workflowId: `docs-generate-${testRepoId}`,
      firstExecutionRunId: "run_docs_123",
    } as any);
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    startWorkflowSpy.mockRestore();
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/docs/generate`, {
      method: "POST",
    });

    const res = await generateDocsPost(req, {
      params: Promise.resolve({ repoId: testRepoId }),
    });

    expect(res.status).toBe(401);
  });

  it("returns 400 Bad Request if repoId is invalid UUID", async () => {
    const req = new NextRequest("http://localhost:3000/api/repos/invalid-uuid/docs/generate", {
      method: "POST",
    });

    const res = await generateDocsPost(req, {
      params: Promise.resolve({ repoId: "invalid-uuid" }),
    });

    expect([400, 403]).toContain(res.status);
  });

  it("returns 403 Forbidden if user is only a contributor/viewer", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation((() => {
      const chain: any = {
        from: () => chain,
        innerJoin: () => chain,
        where: () => chain,
        limit: async () => [{ orgId: testOrgId, role: "viewer" }],
      };
      return chain;
    }) as any);

    const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/docs/generate`, {
      method: "POST",
    });

    const res = await generateDocsPost(req, {
      params: Promise.resolve({ repoId: testRepoId }),
    });

    expect(res.status).toBe(403);
    selectSpy.mockRestore();
  });

  it("successfully triggers Temporal workflow and returns 202 Accepted for maintainers", async () => {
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
          },
        ],
      };
      return chain;
    }) as any);

    const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/docs/generate`, {
      method: "POST",
      body: JSON.stringify({ model: "gpt-4o" }),
    });

    const res = await generateDocsPost(req, {
      params: Promise.resolve({ repoId: testRepoId }),
    });

    expect(res.status).toBe(202);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.status).toBe("pending");
    expect(data.repoId).toBe(testRepoId);
    expect(data.workflowId).toBe(`docs-generate-${testRepoId}`);
    expect(startWorkflowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        repoId: testRepoId,
        orgId: testOrgId,
        repoFullName: "acme/test-repo",
        defaultBranch: "main",
        triggeredByUserId: testUserId,
        model: "gpt-4o",
      })
    );

    selectSpy.mockRestore();
  });

  it("returns 404 if repository is not found in organization", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation(((fields: any) => {
      const chain: any = {
        from: () => ({
          innerJoin: () => chain,
          where: () => ({
            limit: async () => {
              if (fields && "fullName" in fields) {
                return [];
              }
              return [{ orgId: testOrgId, role: "owner" }];
            },
          }),
        }),
      };
      return chain;
    }) as any);

    const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/docs/generate`, {
      method: "POST",
    });

    const res = await generateDocsPost(req, {
      params: Promise.resolve({ repoId: testRepoId }),
    });

    expect(res.status).toBe(404);
    const data = await res.json();
    expect(data.error).toContain("not found");

    selectSpy.mockRestore();
  });

  it("dispatchRepoDocsGeneration starts workflow with correct payload", async () => {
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
          },
        ],
      };
      return chain;
    }) as any);

    const result = await dispatchRepoDocsGeneration({
      repoId: testRepoId,
      orgId: testOrgId,
      userId: testUserId,
      model: "gpt-4o-mini",
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe("pending");
    expect(result.repoId).toBe(testRepoId);
    expect(startWorkflowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        repoId: testRepoId,
        orgId: testOrgId,
        repoFullName: "acme/test-repo",
        defaultBranch: "develop",
        triggeredByUserId: testUserId,
        model: "gpt-4o-mini",
      })
    );

    selectSpy.mockRestore();
  });
});
