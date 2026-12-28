import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as githubSetupGet } from "../src/app/api/github/setup/route";
import { auth } from "../src/lib/auth";
import * as authority from "../src/lib/github/installation-authority";
import { db } from "../src/db";
import * as syncModule from "../src/lib/github/sync";
import { mockUnclaimedInstallationTransaction } from "./helpers/github-database";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testOrgSlug = "acme-corp";
const testInstallationId = "12345678";

const mockAuthUser = {
  id: testUserId,
  email: "owner@devorbit.com",
  name: "acmeowner",
  githubUsername: "acmeowner",
  avatarUrl: "https://github.com/acmeowner.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_setup_test_123",
  userId: testUserId,
  token: "valid_setup_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "GitHub-Setup-Tester/1.0",
};

describe("Task 169: Automated GitHub App Onboarding Setup Callback (/api/github/setup)", () => {
  let authoritySpy: ReturnType<typeof spyOn<typeof authority, "canManageGitHubInstallation">>;
  let selectSpy: ReturnType<typeof spyOn>;
  let updateSpy: ReturnType<typeof spyOn>;
  let syncSpy: ReturnType<typeof spyOn>;
  let transaction: ReturnType<typeof mockUnclaimedInstallationTransaction>;

  beforeEach(() => {
    authoritySpy = spyOn(authority, "canManageGitHubInstallation").mockResolvedValue(true);
    transaction = mockUnclaimedInstallationTransaction();
    // Default mocks
    selectSpy = spyOn(db, "select").mockImplementation((() => {
      const chain: any = {
        from: () => chain,
        innerJoin: () => chain,
        where: () => chain,
        limit: async () => [{ id: testOrgId, orgId: testOrgId, slug: testOrgSlug, role: "owner" }],
      };
      return chain;
    }) as any);

    updateSpy = spyOn(db, "update").mockImplementation((() => {
      const chain: any = {
        set: () => chain,
        where: async () => [{ id: testOrgId, githubInstallationId: testInstallationId }],
      };
      return chain;
    }) as any);

    syncSpy = spyOn(syncModule, "syncRepositories").mockResolvedValue({
      success: true,
      syncedCount: 2,
      repos: [
        {
          id: "r1",
          orgId: testOrgId,
          githubRepoId: "101",
          fullName: "acme-corp/frontend",
          defaultBranch: "main",
          isActive: true,
          ingestionStatus: "pending",
          createdAt: new Date(),
          updatedAt: new Date(),
          testCommand: null,
          lintCommand: null,
          aiIssueTriageEnabled: true,
          aiPrReviewEnabled: true,
          ingestionError: null,
        },
      ] as any,
    });
  });

  afterEach(() => {
    authoritySpy.mockRestore();
    transaction.mockRestore();
    selectSpy?.mockRestore();
    updateSpy?.mockRestore();
    syncSpy?.mockRestore();
  });

  it("requires GitHub installation authority before updating or syncing", async () => {
    authoritySpy.mockResolvedValue(false);
    const session = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    try {
      const res = await githubSetupGet(
        new NextRequest(
          `http://localhost/api/github/setup?installation_id=${testInstallationId}&orgId=${testOrgId}`
        )
      );
      expect(res.status).toBe(403);
      expect(updateSpy).not.toHaveBeenCalled();
      expect(syncSpy).not.toHaveBeenCalled();
    } finally {
      session.mockRestore();
    }
  });

  describe("Security & Cross-Tenant Hijacking Prevention", () => {
    it("The Callback Session Test: rejects unauthenticated requests with 401 Unauthorized without fetching repos or mutating DB", async () => {
      // Mock unauthenticated session
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce(null);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&setup_action=install`
        );
        const res = await githubSetupGet(req);

        // MUST be 401 Unauthorized
        expect(res.status).toBe(401);
        const body = await res.json();
        expect(body.error).toContain("Unauthorized");

        // MUST NOT mutate database or invoke sync
        expect(updateSpy).not.toHaveBeenCalled();
        expect(syncSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request if installation_id parameter is missing", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      try {
        const req = new NextRequest("http://localhost:3000/api/github/setup?setup_action=install");
        const res = await githubSetupGet(req);

        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.error).toContain("Missing required installation_id");
        expect(updateSpy).not.toHaveBeenCalled();
        expect(syncSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("rejects non-owner callers with 403 Forbidden when user is not an owner in target org", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // Mock user role as "maintainer" instead of "owner"
      selectSpy.mockRestore();
      selectSpy = spyOn(db, "select").mockImplementation((() => {
        const chain: any = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => chain,
          limit: async () => [
            { id: testOrgId, orgId: testOrgId, slug: testOrgSlug, role: "maintainer" },
          ],
        };
        return chain;
      }) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&org_id=${testOrgId}`
        );
        const res = await githubSetupGet(req);

        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.error).toContain("owner role required");
        expect(updateSpy).not.toHaveBeenCalled();
        expect(syncSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("rejects callers with 403 Forbidden when user does not own any organizations", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // Return empty owned organizations list
      selectSpy.mockRestore();
      selectSpy = spyOn(db, "select").mockImplementation((() => {
        const chain: any = {
          from: () => chain,
          innerJoin: () => chain,
          where: () => chain,
          limit: async () => [],
        };
        return chain;
      }) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}`
        );
        const res = await githubSetupGet(req);

        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.error).toContain("owner role required");
        expect(updateSpy).not.toHaveBeenCalled();
        expect(syncSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
      }
    });
  });

  describe("Successful Installation & Repository Sync", () => {
    it("updates org githubInstallationId, syncs repositories, and redirects to dashboard with sync=success", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&setup_action=install`
        );
        const res = await githubSetupGet(req);

        // Verify redirect to /dashboard/[orgSlug]/settings/github?sync=success
        expect(res.status).toBe(307);
        const location = res.headers.get("location");
        expect(location).toContain(`/dashboard/${testOrgSlug}/settings/github`);
        expect(location).toContain("sync=success");

        // Verify DB update called
        expect(updateSpy).toHaveBeenCalled();

        // Verify syncRepositories called with installationId and orgId
        expect(syncSpy).toHaveBeenCalledWith(testInstallationId, testOrgId);
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("handles re-installation by overwriting old installation_id and syncing cleanly", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const newInstallationId = "99988877";

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/setup?installation_id=${newInstallationId}&setup_action=install`
        );
        const res = await githubSetupGet(req);

        expect(res.status).toBe(307);
        const location = res.headers.get("location");
        expect(location).toContain(`/dashboard/${testOrgSlug}/settings/github?sync=success`);

        expect(updateSpy).toHaveBeenCalled();
        expect(syncSpy).toHaveBeenCalledWith(newInstallationId, testOrgId);
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("handles sync errors gracefully by redirecting to settings/github?sync=error", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // Mock sync failure
      syncSpy.mockRejectedValueOnce(new Error("GitHub API rate limit exceeded"));

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&setup_action=install`
        );
        const res = await githubSetupGet(req);

        expect(res.status).toBe(307);
        const location = res.headers.get("location");
        expect(location).toContain(`/dashboard/${testOrgSlug}/settings/github`);
        expect(location).toContain("sync=error");
      } finally {
        getSessionSpy.mockRestore();
      }
    });
  });
});
