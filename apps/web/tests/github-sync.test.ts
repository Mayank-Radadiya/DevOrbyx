import { eq } from "drizzle-orm";
import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { db, repos } from "../src/db";
import { syncRepositories } from "../src/lib/github/sync";

const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testInstallationId = "12345678";

describe("Task 169: Repository Synchronization Utility (syncRepositories)", () => {
  let insertSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    insertSpy = spyOn(db, "insert").mockImplementation((() => {
      const chain: any = {
        values: (vals: any) => {
          chain._values = vals;
          return chain;
        },
        onConflictDoUpdate: (conflictObj: any) => {
          chain._conflict = conflictObj;
          return chain;
        },
        returning: async () => [
          {
            id: "repo-uuid-1",
            orgId: testOrgId,
            githubRepoId: chain._values?.githubRepoId || "101",
            fullName: chain._values?.fullName || "org/repo",
            defaultBranch: chain._values?.defaultBranch || "main",
            isActive: true,
            ingestionStatus: "pending",
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      };
      return chain;
    }) as any);
  });

  afterEach(() => {
    insertSpy?.mockRestore();
  });

  describe("Input Validation", () => {
    it("throws error for invalid or non-numeric installationId", async () => {
      expect(syncRepositories("abc", testOrgId)).rejects.toThrow('Invalid installationId: "abc"');
      expect(syncRepositories(-5, testOrgId)).rejects.toThrow("Invalid installationId");
    });

    it("throws error for empty orgId", async () => {
      expect(syncRepositories(testInstallationId, "")).rejects.toThrow("Missing or invalid orgId");
    });
  });

  describe("GitHub API Integration & Pagination", () => {
    it("fetches authorized repositories via Octokit and performs UPSERT into repos table", async () => {
      const mockOctokit = {
        paginate: async () => [
          {
            id: 101,
            name: "web-client",
            full_name: "acme/web-client",
            default_branch: "main",
          },
          {
            id: 102,
            name: "backend-api",
            full_name: "acme/backend-api",
            default_branch: "develop",
          },
        ],
      } as any;

      const result = await syncRepositories(testInstallationId, testOrgId, {
        octokit: mockOctokit,
      });

      expect(result.success).toBe(true);
      expect(result.syncedCount).toBe(2);
      expect(insertSpy).toHaveBeenCalledTimes(2);
    });

    it("falls back to octokit.request if paginate is not a function or throws", async () => {
      const mockOctokit = {
        request: async () => ({
          data: {
            repositories: [
              {
                id: 201,
                name: "single-repo",
                full_name: "acme/single-repo",
                default_branch: "master",
              },
            ],
          },
        }),
      } as any;

      const result = await syncRepositories(testInstallationId, testOrgId, {
        octokit: mockOctokit,
      });

      expect(result.success).toBe(true);
      expect(result.syncedCount).toBe(1);
    });

    it("handles GitHub API error without throwing and returns success=false with error message", async () => {
      const mockOctokit = {
        paginate: async () => {
          throw new Error("Bad credentials");
        },
        request: async () => {
          throw new Error("Bad credentials");
        },
      } as any;

      const result = await syncRepositories(testInstallationId, testOrgId, {
        octokit: mockOctokit,
      });

      expect(result.success).toBe(false);
      expect(result.syncedCount).toBe(0);
      expect(result.error).toContain("Bad credentials");
    });
  });

  describe("Edge Cases: Partial Uninstalls & Re-installs", () => {
    it("safely configures onConflictDoUpdate targeting repos.githubRepoId", async () => {
      let conflictTargetCaptured: any = null;
      let conflictSetCaptured: Record<string, unknown> | undefined;
      let conflictGuard: unknown;

      insertSpy.mockRestore();
      insertSpy = spyOn(db, "insert").mockImplementation((() => {
        const chain: any = {
          values: () => chain,
          onConflictDoUpdate: (config: any) => {
            conflictTargetCaptured = config.target;
            conflictSetCaptured = config.set;
            conflictGuard = config.setWhere;
            return chain;
          },
          returning: async () => [
            {
              id: "reinstalled-repo-id",
              orgId: testOrgId,
              githubRepoId: "301",
              fullName: "acme/service",
              defaultBranch: "main",
            },
          ],
        };
        return chain;
      }) as any);

      const mockOctokit = {
        request: async () => ({
          data: {
            repositories: [
              {
                id: 301,
                name: "service",
                full_name: "acme/service",
                default_branch: "main",
              },
            ],
          },
        }),
      } as any;

      const result = await syncRepositories(testInstallationId, testOrgId, {
        octokit: mockOctokit,
      });

      expect(result.success).toBe(true);
      expect(result.syncedCount).toBe(1);

      // Verify onConflictDoUpdate target matches repos.githubRepoId
      expect(conflictTargetCaptured).toBe(repos.githubRepoId);
      expect(conflictSetCaptured).not.toHaveProperty("orgId");
      expect(conflictGuard).toEqual(eq(repos.orgId, testOrgId));
      expect(conflictSetCaptured?.isActive).toBe(true);
      expect(conflictSetCaptured?.isPrivate).toBe(true);
      expect(conflictSetCaptured?.ingestionStatus).toBe("pending");
    });

    it("uses defaultBranch 'main' when default_branch is missing or empty in GitHub API response", async () => {
      let insertedValues: any = null;

      insertSpy.mockRestore();
      insertSpy = spyOn(db, "insert").mockImplementation((() => {
        const chain: any = {
          values: (vals: any) => {
            insertedValues = vals;
            return chain;
          },
          onConflictDoUpdate: () => chain,
          returning: async () => [insertedValues],
        };
        return chain;
      }) as any);

      const mockOctokit = {
        request: async () => ({
          data: {
            repositories: [
              {
                id: 401,
                name: "legacy-repo",
                full_name: "acme/legacy-repo",
                default_branch: "",
              },
            ],
          },
        }),
      } as any;

      await syncRepositories(testInstallationId, testOrgId, {
        octokit: mockOctokit,
      });

      expect(insertedValues.defaultBranch).toBe("main");
      expect(insertedValues.githubRepoId).toBe("401");
    });
  });
});
