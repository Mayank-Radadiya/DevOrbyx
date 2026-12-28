import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as repoConfigPost } from "../src/app/api/repos/[repoId]/settings/config/route";
import { POST as orgRepoConfigPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/settings/config/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import * as configPrModule from "../src/lib/github/config-pr";
import * as auditLoggerModule from "../src/lib/audit-logger";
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
  email: "maintainer@devorbit.com",
  name: "octodev",
  avatarUrl: "https://github.com/octodev.png",
  githubId: "98765432",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_config_update_123",
  userId: testUserId,
  token: "valid_config_update_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Config-Update-Tester/1.0",
};

const mockActiveRepo = {
  id: testRepoId,
  orgId: testOrgId,
  fullName: "acme/devorbit-engine",
  isActive: true,
};

function createSelectMock(userRole: string | null, repoRecord: any = mockActiveRepo) {
  return spyOn(db, "select").mockImplementation(((fields?: any) => {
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
    // Repo lookup query in config route
    if (fields && (fields.id || fields.fullName || fields.orgId)) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(repoRecord ? [repoRecord] : []),
          }),
        }),
      };
    }
    // General fallback
    return {
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve(repoRecord ? [repoRecord] : []),
        }),
      }),
    };
  }) as any);
}

describe("Config Update Route: POST /api/repos/[repoId]/settings/config (Task 141)", () => {
  useEmptyIpAllowlist(testOrgId);

  let getSessionSpy: ReturnType<typeof spyOn>;
  let createPrSpy: ReturnType<typeof spyOn>;
  let auditSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    createPrSpy = spyOn(configPrModule, "createConfigPullRequest").mockResolvedValue({
      prUrl: "https://github.com/acme/devorbit-engine/pull/42",
      prNumber: 42,
      branch: "devorbit/update-config-12345678-abc",
    });
    auditSpy = spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({
      id: "audit-log-1",
    } as any);
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    createPrSpy.mockRestore();
    auditSpy.mockRestore();
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/settings/config`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        blast_radius: { max_files: 15 },
      }),
    });

    const res = await repoConfigPost(req, {
      params: Promise.resolve({ repoId: testRepoId }),
    });

    expect(res.status).toBe(401);
  });

  it("returns 400 Bad Request if repoId has invalid UUID format", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/repos/not-a-valid-uuid/settings/config",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blast_radius: { max_files: 15 },
        }),
      }
    );

    const res = await repoConfigPost(req, {
      params: Promise.resolve({ repoId: "not-a-valid-uuid" }),
    });

    expect(res.status).toBe(400);
  });

  it("returns 404 Not Found if repository does not exist in DB", async () => {
    const selectSpy = createSelectMock("maintainer", null);

    try {
      const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/settings/config`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blast_radius: { max_files: 15 },
        }),
      });

      const res = await repoConfigPost(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(404);
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("returns 403 Forbidden if caller has only contributor or viewer role (non-maintainer)", async () => {
    const selectSpy = createSelectMock("contributor");

    try {
      const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/settings/config`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blast_radius: { max_files: 15 },
        }),
      });

      const res = await repoConfigPost(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(403);
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("returns 400 Bad Request if JSON payload fails validation", async () => {
    const selectSpy = createSelectMock("maintainer");

    try {
      const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/settings/config`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blast_radius: { max_files: -5 }, // negative integer fails validation
        }),
      });

      const res = await repoConfigPost(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe("Validation failed");
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("successfully creates PR and returns 201 for Maintainer with valid payload", async () => {
    const selectSpy = createSelectMock("maintainer");

    try {
      const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/settings/config`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          no_go_zones: ["src/security/**"],
          blast_radius: { max_files: 20, max_lines: 600 },
          testing: { test_command: "bun test", lint_command: "bun run lint" },
          model: { provider: "anthropic", name: "claude-3-7-sonnet" },
        }),
      });

      const res = await repoConfigPost(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.prUrl).toBe("https://github.com/acme/devorbit-engine/pull/42");
      expect(data.prNumber).toBe(42);
      expect(data.branch).toBe("devorbit/update-config-12345678-abc");

      expect(createPrSpy).toHaveBeenCalledTimes(1);
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("delegates org-scoped POST /api/orgs/[orgId]/repos/[repoId]/settings/config properly", async () => {
    const selectSpy = createSelectMock("owner");

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/settings/config`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            no_go_zones: ["apps/api/secrets/**"],
          }),
        }
      );

      const res = await orgRepoConfigPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.prUrl).toBe("https://github.com/acme/devorbit-engine/pull/42");
    } finally {
      selectSpy.mockRestore();
    }
  });
});
