import { describe, expect, it, mock, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as getAvailableRepos } from "../src/app/api/orgs/[orgId]/repos/available/route";
import {
  POST as activateRepoPost,
  GET as listActiveReposGet,
} from "../src/app/api/orgs/[orgId]/repos/route";
import {
  DELETE as deactivateRepoDelete,
  PATCH as updateRepoPatch,
} from "../src/app/api/orgs/[orgId]/repos/[repoId]/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import * as githubLib from "../src/lib/github";
import * as installationModule from "../src/lib/webhooks/installation";
import * as resolverModule from "../src/lib/github/installation-resolver";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testOtherOrgId = "b2222222-2222-2222-2222-222222222222";
const testRepoId = "c1111111-1111-1111-1111-111111111111";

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
  id: "sess_repos_test_123",
  userId: testUserId,
  token: "valid_repos_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Repos-Tester/1.0",
};

describe("Task 47: Repository Listing, Activation, and Deactivation API Suite", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let insertSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    insertSpy = spyOn(
      db as unknown as { insert: (...args: any[]) => any },
      "insert"
    ).mockImplementation((() => ({
      values: () => ({
        returning: async () => [{ id: "mock_audit_id" }],
      }),
    })) as any);
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    insertSpy.mockRestore();
  });

  describe("GET /api/orgs/[orgId]/repos/available", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      getSessionSpy.mockResolvedValueOnce(null);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos/available`);
      const res = await getAvailableRepos(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Unauthorized");
    });

    it("returns 403 Forbidden if user is only a contributor (maintainer required)", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "contributor" }]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos/available`);
        const res = await getAvailableRepos(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Forbidden");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request if GitHub App is not connected to this organization", async () => {
      let callCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => {
              callCount++;
              if (callCount === 1) {
                // RBAC check
                return Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]);
              }
              // Org check: githubInstallationId is null
              return Promise.resolve([{ id: testOrgId, githubInstallationId: null }]);
            },
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos/available`);
        const res = await getAvailableRepos(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("GitHub App not connected");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("successfully fetches and paginates accessible repositories from GitHub", async () => {
      let callCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          // where() itself is awaitable: the available route issues this
          // query with no trailing .limit().
          where: () => {
            callCount++;
            let rows: Array<Record<string, unknown>>;
            if (callCount === 1) {
              rows = [{ orgId: testOrgId, role: "owner" }];
            } else if (callCount === 2) {
              rows = [{ id: testOrgId, githubInstallationId: "12345678" }];
            } else {
              // Third select: already-activated repos (none active here)
              rows = [];
            }
            const chain: any = Promise.resolve(rows);
            chain.limit = () => Promise.resolve(rows);
            return chain;
          },
        }),
      })) as any);

      const mockOctokit = {
        paginate: spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
          paginate: async (_method: any, _options: any) => [
            {
              id: 101,
              full_name: "acme/web-app",
              default_branch: "main",
            },
            {
              id: 102,
              full_name: "acme/api-service",
              default_branch: "develop",
            },
          ],
          rest: {
            apps: {
              listReposAccessibleToInstallation: () => {},
            },
          },
        } as any),
      };

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos/available`);
        const res = await getAvailableRepos(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(Array.isArray(data)).toBe(true);
        expect(data.length).toBe(2);
        expect(data[0]).toEqual({
          github_repo_id: 101,
          full_name: "acme/web-app",
          default_branch: "main",
        });
        expect(data[1]).toEqual({
          github_repo_id: 102,
          full_name: "acme/api-service",
          default_branch: "develop",
        });
      } finally {
        selectSpy.mockRestore();
        mockOctokit.paginate.mockRestore();
      }
    });

    it("filters out already-activated repositories server-side", async () => {
      let callCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          // where() itself is awaitable: the available route issues this
          // query with no trailing .limit().
          where: () => {
            callCount++;
            let rows: Array<Record<string, unknown>>;
            if (callCount === 1) {
              rows = [{ orgId: testOrgId, role: "owner" }];
            } else if (callCount === 2) {
              rows = [{ id: testOrgId, githubInstallationId: "12345678" }];
            } else {
              // Third select: repos already activated for this org
              rows = [{ githubRepoId: "101" }];
            }
            const chain: any = Promise.resolve(rows);
            chain.limit = () => Promise.resolve(rows);
            return chain;
          },
        }),
      })) as any);

      const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
        paginate: async (_method: any, _options: any) => [
          {
            id: 101,
            full_name: "acme/web-app",
            default_branch: "main",
          },
          {
            id: 102,
            full_name: "acme/api-service",
            default_branch: "develop",
          },
        ],
        rest: {
          apps: {
            listReposAccessibleToInstallation: () => {},
          },
        },
      } as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos/available`);
        const res = await getAvailableRepos(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.length).toBe(1);
        expect(data[0].github_repo_id).toBe(102);
        expect(data[0].full_name).toBe("acme/api-service");
      } finally {
        selectSpy.mockRestore();
        octokitSpy.mockRestore();
      }
    });

    it("clears stale installation ID and returns 400 when GitHub returns 404 Not Found", async () => {
      let callCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => {
            callCount++;
            let rows: Array<Record<string, unknown>>;
            if (callCount === 1) {
              rows = [{ orgId: testOrgId, role: "owner" }];
            } else {
              rows = [{ id: testOrgId, githubInstallationId: "stale-installation-999" }];
            }
            const chain: any = Promise.resolve(rows);
            chain.limit = () => Promise.resolve(rows);
            return chain;
          },
        }),
      })) as any);

      let updatedValues: any = null;
      const updateSpy = spyOn(db, "update").mockImplementation((() => ({
        set: (vals: any) => {
          updatedValues = vals;
          return {
            where: () => Promise.resolve([]),
          };
        },
      })) as any);

      const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
        paginate: async () => {
          const err: any = new Error("Not Found");
          err.status = 404;
          throw err;
        },
        rest: {
          apps: {
            listReposAccessibleToInstallation: () => {},
          },
        },
      } as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos/available`);
        const res = await getAvailableRepos(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("GitHub App not connected");
        expect(updatedValues?.githubInstallationId).toBeNull();
      } finally {
        selectSpy.mockRestore();
        updateSpy.mockRestore();
        octokitSpy.mockRestore();
      }
    });

    it("requires reconnection instead of guessing a replacement for a stale installation", async () => {
      let callCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => {
            callCount++;
            let rows: Array<Record<string, unknown>>;
            if (callCount === 1) {
              rows = [{ orgId: testOrgId, role: "owner" }];
            } else if (callCount === 2) {
              rows = [
                {
                  id: testOrgId,
                  slug: "test-slug",
                  name: "Test Org",
                  githubInstallationId: "stale-111",
                },
              ];
            } else {
              rows = [];
            }
            const chain: any = Promise.resolve(rows);
            chain.limit = () => Promise.resolve(rows);
            return chain;
          },
        }),
      })) as any);

      const updateSpy = spyOn(db, "update").mockImplementation((() => ({
        set: () => ({ where: async () => [] }),
      })) as never);
      const resolverSpy = spyOn(resolverModule, "resolveActiveInstallation").mockResolvedValue(
        "reconciled-inst-222"
      );

      const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(((
        instId: string | number
      ) => {
        return {
          paginate: async () => {
            if (String(instId) === "stale-111") {
              const err: any = new Error("Not Found");
              err.status = 404;
              throw err;
            }
            return [
              {
                id: 501,
                full_name: "test-user/reconciled-repo",
                default_branch: "main",
              },
            ];
          },
          rest: {
            apps: {
              listReposAccessibleToInstallation: () => {},
            },
          },
        } as any;
      }) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos/available`);
        const res = await getAvailableRepos(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({
          error: "GitHub App not connected to this organization",
        });
        expect(octokitSpy).toHaveBeenCalledTimes(1);
        expect(octokitSpy).toHaveBeenCalledWith("stale-111");
        expect(resolverSpy).not.toHaveBeenCalled();
      } finally {
        selectSpy.mockRestore();
        updateSpy.mockRestore();
        resolverSpy.mockRestore();
        octokitSpy.mockRestore();
      }
    });
  });

  describe("POST /api/orgs/[orgId]/repos (Activate Repo Route)", () => {
    it("returns 400 Bad Request on invalid request body", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}), // Missing required fields
        });

        const res = await activateRepoPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toBe("Validation failed");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request if GitHub App is not connected to target organization", async () => {
      let selectCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => {
              selectCount++;
              if (selectCount === 1) {
                return Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]);
              }
              return Promise.resolve([{ id: testOrgId, githubInstallationId: null }]);
            },
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            github_repo_id: 987654,
            full_name: "acme/awesome-service",
            default_branch: "main",
          }),
        });

        const res = await activateRepoPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("GitHub App not connected");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it.each([
      ["repository absent from installation", 999999, "fixture/unknown"],
      ["stale repository name", 111, "acme/previous-repo-name"],
    ])("returns 403 for %s", async (_case, githubRepoId, fullName) => {
      let selectCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => {
              selectCount++;
              if (selectCount === 1) {
                return Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]);
              }
              return Promise.resolve([{ id: testOrgId, githubInstallationId: "12345678" }]);
            },
          }),
        }),
      })) as any);

      const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
        paginate: async () => [{ id: 111, full_name: "acme/other-repo" }],
        rest: {
          apps: {
            listReposAccessibleToInstallation: () => {},
          },
        },
      } as any);

      const insertSpy = spyOn(db, "insert").mockImplementation(() => {
        throw new Error("Activation must stop before persistence");
      });
      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            github_repo_id: githubRepoId,
            full_name: fullName,
            default_branch: "main",
          }),
        });

        const res = await activateRepoPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(403);
        expect(insertSpy).not.toHaveBeenCalled();
        const data = await res.json();
        expect(data.error).toContain("Repository is not accessible");
      } finally {
        selectSpy.mockRestore();
        octokitSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });

    it("Cross-Org Guard: returns 409 Conflict if repo is already connected to another org", async () => {
      let selectCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => {
              selectCount++;
              if (selectCount === 1) {
                return Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]);
              }
              if (selectCount === 2) {
                return Promise.resolve([{ id: testOrgId, githubInstallationId: "12345678" }]);
              }
              // A different org already owns this github_repo_id
              return Promise.resolve([{ id: "other-repo-row", orgId: testOtherOrgId }]);
            },
          }),
        }),
      })) as any);

      const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
        paginate: async () => [{ id: 987654, full_name: "acme/awesome-service" }],
        rest: {
          apps: {
            listReposAccessibleToInstallation: () => {},
          },
        },
      } as any);

      const insertSpy = spyOn(db, "insert").mockImplementation((() => {
        throw new Error("insert must not run on cross-org conflict");
      }) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            github_repo_id: 987654,
            full_name: "acme/awesome-service",
            default_branch: "main",
          }),
        });

        const res = await activateRepoPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(409);
        const data = await res.json();
        expect(data.error).toContain("different organization");
      } finally {
        selectSpy.mockRestore();
        octokitSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });

    it("successfully activates a verified repository with ingestion_status 'pending'", async () => {
      let selectCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => {
              selectCount++;
              if (selectCount === 1) {
                return Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]);
              }
              if (selectCount === 2) {
                return Promise.resolve([{ id: testOrgId, githubInstallationId: "12345678" }]);
              }
              // Cross-org guard (select 3) + existing-repo lookup (select 4):
              // no other org owns this github_repo_id, no existing row.
              return Promise.resolve([]);
            },
          }),
        }),
      })) as any);

      const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
        paginate: async () => [{ id: 987654, full_name: "acme/awesome-service", private: true }],
        rest: {
          apps: {
            listReposAccessibleToInstallation: () => {},
          },
        },
      } as any);

      const mockNewRepo = {
        id: testRepoId,
        orgId: testOrgId,
        githubRepoId: "987654",
        fullName: "acme/awesome-service",
        defaultBranch: "main",
        isActive: true,
        ingestionStatus: "pending",
        testCommand: "npm test",
        lintCommand: "npm run lint",
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const persist = mock<(values: unknown) => void>();
      const conflict = mock<(options: unknown) => void>();
      const insertSpy = spyOn(db, "insert").mockImplementation((() => ({
        values: (values: unknown) => {
          persist(values);
          return {
            onConflictDoUpdate: (options: unknown) => {
              conflict(options);
              return { returning: () => Promise.resolve([mockNewRepo]) };
            },
          };
        },
      })) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            github_repo_id: 987654,
            full_name: "acme/awesome-service",
            default_branch: "main",
            test_command: "npm test",
            lint_command: "npm run lint",
          }),
        });

        const res = await activateRepoPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(201);
        const data = await res.json();
        expect(data.id).toBe(testRepoId);
        expect(data.githubRepoId).toBe("987654");
        expect(data.isActive).toBe(true);
        expect(data.ingestionStatus).toBe("pending");
        expect([persist.mock.calls[0]?.[0], conflict.mock.calls[0]?.[0]]).toEqual([
          expect.objectContaining({ isPrivate: true }),
          expect.objectContaining({
            set: expect.objectContaining({ isPrivate: true }),
            setWhere: expect.anything(),
          }),
        ]);
      } finally {
        selectSpy.mockRestore();
        octokitSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });

    it("The Repo Upsert Test: re-activates an existing deactivated repository", async () => {
      let selectCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => {
              selectCount++;
              if (selectCount === 1) {
                return Promise.resolve([{ orgId: testOrgId, role: "owner" }]);
              }
              if (selectCount === 2) {
                return Promise.resolve([{ id: testOrgId, githubInstallationId: "12345678" }]);
              }
              // Cross-org guard (select 3) + existing-repo lookup (select 4):
              // no other org owns this github_repo_id, no existing row.
              return Promise.resolve([]);
            },
          }),
        }),
      })) as any);

      const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
        paginate: async () => [{ id: 987654, full_name: "acme/awesome-service" }],
        rest: {
          apps: {
            listReposAccessibleToInstallation: () => {},
          },
        },
      } as any);

      const reActivatedRepo = {
        id: testRepoId,
        orgId: testOrgId,
        githubRepoId: "987654",
        fullName: "acme/awesome-service",
        defaultBranch: "main",
        isActive: true,
        ingestionStatus: "pending",
        createdAt: new Date(Date.now() - 10000),
        updatedAt: new Date(),
      };

      const insertSpy = spyOn(db, "insert").mockImplementation((() => ({
        values: () => ({
          onConflictDoUpdate: () => ({
            returning: () => Promise.resolve([reActivatedRepo]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            githubRepoId: "987654",
            fullName: "acme/awesome-service",
            defaultBranch: "main",
          }),
        });

        const res = await activateRepoPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(201);
        const data = await res.json();
        expect(data.isActive).toBe(true);
        expect(data.ingestionStatus).toBe("pending");
      } finally {
        selectSpy.mockRestore();
        octokitSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });
  });

  describe("GET /api/orgs/[orgId]/repos (List Active Repos)", () => {
    it("allows viewers to list only active repositories", async () => {
      const activeRepoList = [
        {
          id: testRepoId,
          orgId: testOrgId,
          githubRepoId: "987654",
          fullName: "acme/awesome-service",
          defaultBranch: "main",
          isActive: true,
          ingestionStatus: "ready",
          createdAt: new Date(),
        },
      ];

      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "viewer" }]),
            orderBy: () => Promise.resolve(activeRepoList),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`);
        const res = await listActiveReposGet(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(Array.isArray(data)).toBe(true);
        expect(data.length).toBe(1);
        expect(data[0].isActive).toBe(true);
      } finally {
        selectSpy.mockRestore();
      }
    });
  });

  describe("DELETE /api/orgs/[orgId]/repos/[repoId] (Deactivate Repo)", () => {
    it("returns 400 Bad Request if repoId is invalid UUID", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/invalid-uuid`,
          { method: "DELETE" }
        );
        const res = await deactivateRepoDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: "invalid-uuid" }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Invalid repository ID");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 404 Not Found if repository does not belong to target organization (Cross-Tenant Isolation)", async () => {
      let selectCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => {
              selectCount++;
              if (selectCount === 1) {
                return Promise.resolve([{ orgId: testOtherOrgId, role: "maintainer" }]);
              }
              // Repo not found in this orgId
              return Promise.resolve([]);
            },
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOtherOrgId}/repos/${testRepoId}`,
          { method: "DELETE" }
        );
        const res = await deactivateRepoDelete(req, {
          params: Promise.resolve({ orgId: testOtherOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(404);
        const data = await res.json();
        expect(data.error).toContain("Repository not found in this organization");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("rejects contributors with 403 Forbidden on deactivate repository endpoint", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "contributor" }]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}`,
          { method: "DELETE" }
        );
        const res = await deactivateRepoDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Forbidden");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("successfully soft-deletes repository by setting is_active = false and enqueues Task 146 cleanup job", async () => {
      let selectCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => {
              selectCount++;
              if (selectCount === 1) {
                return Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]);
              }
              return Promise.resolve([
                {
                  id: testRepoId,
                  orgId: testOrgId,
                  fullName: "acme/awesome-service",
                  isActive: true,
                },
              ]);
            },
          }),
        }),
      })) as any);

      const deactivatedRepo = {
        id: testRepoId,
        orgId: testOrgId,
        fullName: "acme/awesome-service",
        isActive: false,
        updatedAt: new Date(),
      };

      const updateSpy = spyOn(db, "update").mockImplementation((() => ({
        set: () => ({
          where: () => ({
            returning: () => Promise.resolve([deactivatedRepo]),
          }),
        }),
      })) as any);

      const cleanupSpy = spyOn(installationModule, "enqueueRepoCleanupJob").mockResolvedValue();

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}`,
          { method: "DELETE" }
        );
        const res = await deactivateRepoDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.repo.isActive).toBe(false);
        expect(cleanupSpy).toHaveBeenCalledWith(testRepoId);
      } finally {
        selectSpy.mockRestore();
        updateSpy.mockRestore();
        cleanupSpy.mockRestore();
      }
    });
  });

  describe("PATCH /api/orgs/[orgId]/repos/[repoId] (AI Feature Toggles)", () => {
    it("returns 400 Bad Request if repoId is invalid UUID", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/invalid-uuid`,
          {
            method: "PATCH",
            body: JSON.stringify({ aiIssueTriageEnabled: false }),
            headers: { "Content-Type": "application/json" },
          }
        );
        const res = await updateRepoPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: "invalid-uuid" }),
        });

        expect(res.status).toBe(400);
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("rejects contributors with 403 Forbidden", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "contributor" }]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}`,
          {
            method: "PATCH",
            body: JSON.stringify({ aiIssueTriageEnabled: false }),
            headers: { "Content-Type": "application/json" },
          }
        );
        const res = await updateRepoPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(403);
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 400 on invalid body (non-boolean flag)", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}`,
          {
            method: "PATCH",
            body: JSON.stringify({ aiIssueTriageEnabled: "yes" }),
            headers: { "Content-Type": "application/json" },
          }
        );
        const res = await updateRepoPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Validation failed");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 404 when repository belongs to another organization (Cross-Tenant Isolation)", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOtherOrgId, role: "maintainer" }]),
          }),
        }),
      })) as any);
      const updateSpy = spyOn(db, "update").mockImplementation((() => ({
        set: () => ({
          where: () => ({
            returning: () => Promise.resolve([]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOtherOrgId}/repos/${testRepoId}`,
          {
            method: "PATCH",
            body: JSON.stringify({ aiIssueTriageEnabled: false }),
            headers: { "Content-Type": "application/json" },
          }
        );
        const res = await updateRepoPatch(req, {
          params: Promise.resolve({ orgId: testOtherOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(404);
        const data = await res.json();
        expect(data.error).toContain("Repository not found in this organization");
      } finally {
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });

    it("successfully updates aiIssueTriageEnabled for maintainer", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]),
          }),
        }),
      })) as any);
      const updatedRepo = {
        id: testRepoId,
        fullName: "acme/awesome-service",
        aiIssueTriageEnabled: false,
      };
      const updateSpy = spyOn(db, "update").mockImplementation((() => ({
        set: () => ({
          where: () => ({
            returning: () => Promise.resolve([updatedRepo]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}`,
          {
            method: "PATCH",
            body: JSON.stringify({ aiIssueTriageEnabled: false }),
            headers: { "Content-Type": "application/json" },
          }
        );
        const res = await updateRepoPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.repo.aiIssueTriageEnabled).toBe(false);
      } finally {
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });

    it("returns 400 when body contains no AI settings keys", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}`,
          {
            method: "PATCH",
            body: JSON.stringify({}),
            headers: { "Content-Type": "application/json" },
          }
        );
        const res = await updateRepoPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Validation failed");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("successfully updates aiPrReviewEnabled for maintainer", async () => {
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]),
          }),
        }),
      })) as any);
      const updatedRepo = {
        id: testRepoId,
        fullName: "acme/awesome-service",
        aiPrReviewEnabled: false,
      };
      let capturedSet: Record<string, unknown> | null = null;
      const updateSpy = spyOn(db, "update").mockImplementation((() => ({
        set: (patch: Record<string, unknown>) => ({
          where: () => ({
            returning: () => {
              capturedSet = patch;
              return Promise.resolve([updatedRepo]);
            },
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}`,
          {
            method: "PATCH",
            body: JSON.stringify({ aiPrReviewEnabled: false }),
            headers: { "Content-Type": "application/json" },
          }
        );
        const res = await updateRepoPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.repo.aiPrReviewEnabled).toBe(false);
        expect(capturedSet).toMatchObject({ aiPrReviewEnabled: false });
        expect(capturedSet).not.toHaveProperty("aiIssueTriageEnabled");
      } finally {
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });
  });
});
