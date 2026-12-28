import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as githubSetupGet } from "../src/app/api/github/setup/route";
import { auth } from "../src/lib/auth";
import * as authority from "../src/lib/github/installation-authority";
import { type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { mockGitHubStateStore } from "./helpers/github-state";
import { db } from "../src/db";
import * as syncModule from "../src/lib/github/sync";
import * as ingestion from "../src/app/api/repos/[repoId]/ingest/route";
import { mockUnclaimedInstallationTransaction } from "./helpers/github-database";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const otherOrgId = "c1111111-1111-1111-1111-111111111111";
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
  let ingestionSpy: ReturnType<typeof spyOn<typeof ingestion, "dispatchRepoIngestion">>;
  let transaction: ReturnType<typeof mockUnclaimedInstallationTransaction>;

  let stateStore: ReturnType<typeof mockGitHubStateStore>;
  let savedInstallation: string | null;
  const dialect = new PgDialect();

  beforeEach(() => {
    stateStore = mockGitHubStateStore();
    savedInstallation = null;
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

    updateSpy = spyOn(db, "update").mockImplementation((() => ({
      set: ({ githubInstallationId }: { githubInstallationId: string }) => ({
        where: (condition: SQL) => {
          const query = dialect.sqlToQuery(condition);
          const rows =
            savedInstallation &&
            query.sql.includes('"orgs"."github_installation_id" is null') &&
            !query.params.includes(savedInstallation)
              ? []
              : [{ id: testOrgId }];
          if (rows.length) savedInstallation = githubInstallationId;
          return Object.assign(Promise.resolve(rows), { returning: async () => rows });
        },
      }),
    })) as unknown as typeof db.update);

    ingestionSpy = spyOn(ingestion, "dispatchRepoIngestion").mockResolvedValue({
      success: true,
      repoId: "r1",
      workflowId: "github-setup-test",
      status: "pending",
    });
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
    stateStore.mockRestore();
    authoritySpy.mockRestore();
    transaction.mockRestore();
    selectSpy?.mockRestore();
    updateSpy?.mockRestore();
    syncSpy?.mockRestore();
    ingestionSpy.mockRestore();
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
          `http://localhost/api/github/setup?installation_id=${testInstallationId}&state=${await stateStore.state(testUserId, testOrgId)}`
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
          `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&state=${await stateStore.state(testUserId, testOrgId)}`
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
        expect(body.error.message).toContain("Missing or invalid installation_id");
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
          `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&state=${await stateStore.state(testUserId, testOrgId)}`
        );
        const res = await githubSetupGet(req);

        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.error.message).toContain("owner role required");
        expect(updateSpy).not.toHaveBeenCalled();
        expect(syncSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("rejects callers with 403 Forbidden when the signed org has no owner membership", async () => {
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
          `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&state=${await stateStore.state(testUserId, testOrgId)}`
        );
        const res = await githubSetupGet(req);

        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.error.message).toContain("owner role required");
        expect(updateSpy).not.toHaveBeenCalled();
        expect(syncSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
      }
    });
  });

  it.each(["", `&orgId=${testOrgId}`, `&org_id=${testOrgId}`])(
    "requires signed state even when the caller owns an organization (%s)",
    async (legacyContext) => {
      const session = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });
      try {
        const response = await githubSetupGet(
          new NextRequest(
            `http://localhost/api/github/setup?installation_id=${testInstallationId}${legacyContext}`,
            { headers: { cookie: `devorbit_active_org_id=${testOrgId}` } }
          )
        );
        expect(response.status).toBe(400);
        expect(updateSpy).not.toHaveBeenCalled();
        expect(syncSpy).not.toHaveBeenCalled();
      } finally {
        session.mockRestore();
      }
    }
  );

  it("rejects missing state without selecting an owner membership", async () => {
    const session = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    try {
      const response = await githubSetupGet(
        new NextRequest(`http://localhost/api/github/setup?installation_id=${testInstallationId}`)
      );
      expect(response.status).toBe(400);
      expect(selectSpy).not.toHaveBeenCalled();
    } finally {
      session.mockRestore();
    }
  });

  it.each(["forged", "expired", "cross-user", "unregistered"] as const)(
    "rejects %s state before writes or sync",
    async (kind) => {
      const session = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });
      try {
        const state = await stateStore.state(
          kind === "cross-user" ? otherOrgId : testUserId,
          testOrgId,
          {
            forged: kind === "forged",
            expiresIn: kind === "expired" ? -10 : 600,
            registered: kind !== "unregistered",
          }
        );
        const response = await githubSetupGet(
          new NextRequest(
            `http://localhost/api/github/setup?installation_id=${testInstallationId}&state=${state}`
          )
        );
        expect(response.status).toBe(403);
        expect(updateSpy).not.toHaveBeenCalled();
        expect(syncSpy).not.toHaveBeenCalled();
      } finally {
        session.mockRestore();
      }
    }
  );

  it("rejects a signed state's use with a different org", async () => {
    const session = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    try {
      const state = await stateStore.state(testUserId, testOrgId);
      const response = await githubSetupGet(
        new NextRequest(
          `http://localhost/api/github/setup?installation_id=${testInstallationId}&state=${state}&orgId=${otherOrgId}`
        )
      );
      expect(response.status).toBe(403);
      expect(updateSpy).not.toHaveBeenCalled();
      expect(syncSpy).not.toHaveBeenCalled();
    } finally {
      session.mockRestore();
    }
  });

  it("consumes state once across concurrent setup requests", async () => {
    const session = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    try {
      const state = await stateStore.state(testUserId, testOrgId);
      const url = `http://localhost/api/github/setup?installation_id=${testInstallationId}&state=${state}`;
      const responses = await Promise.all([
        githubSetupGet(new NextRequest(url)),
        githubSetupGet(new NextRequest(url)),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([307, 403]);
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(syncSpy).toHaveBeenCalledTimes(1);
    } finally {
      session.mockRestore();
    }
  });

  describe("Successful Installation & Repository Sync", () => {
    it("updates org githubInstallationId, syncs repositories, and redirects to dashboard with sync=success", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&state=${await stateStore.state(testUserId, testOrgId)}`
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
        expect(ingestionSpy).toHaveBeenCalledWith({
          repoId: "r1",
          orgId: testOrgId,
          userId: testUserId,
        });
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("refuses to replace an existing installation before syncing", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      savedInstallation = testInstallationId;
      const newInstallationId = "99988877";

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/setup?installation_id=${newInstallationId}&state=${await stateStore.state(testUserId, testOrgId)}`
        );
        const res = await githubSetupGet(req);

        expect(res.status).toBe(409);
        expect(savedInstallation).toBe(testInstallationId);
        expect(syncSpy).not.toHaveBeenCalled();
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
          `http://localhost:3000/api/github/setup?installation_id=${testInstallationId}&state=${await stateStore.state(testUserId, testOrgId)}`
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
