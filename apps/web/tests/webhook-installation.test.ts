import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { db, orgs } from "../src/db";
import {
  enqueueDisconnectCleanupJob,
  enqueueRepoCleanupJob,
  handleInstallationEvent,
  type GitHubInstallationPayload,
} from "../src/lib/webhooks/installation";
import * as installationModule from "../src/lib/webhooks/installation";
import * as temporalModule from "../src/lib/temporal";
import { processWebhookAsync } from "../src/lib/webhook-router";

describe("Task 52: GitHub Installation & Repository Sync Webhook Suite", () => {
  const mockOrgId = "b1111111-1111-1111-1111-111111111111";
  const mockInstallationId = "12345";

  let storedOrg: {
    id: string;
    name: string;
    slug: string;
    githubInstallationId: string | null;
    createdAt: Date;
    updatedAt: Date;
  };

  let storedRepos: Array<{
    id: string;
    orgId: string;
    githubRepoId: string;
    fullName: string;
    defaultBranch: string;
    isActive: boolean;
    ingestionStatus: "pending" | "indexing" | "ready" | "error";
    createdAt: Date;
    updatedAt: Date;
  }>;

  beforeEach(() => {
    storedOrg = {
      id: mockOrgId,
      name: "Acme Corporation",
      slug: "acme-corp",
      githubInstallationId: mockInstallationId,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    storedRepos = [
      {
        id: "r1111111-1111-1111-1111-111111111111",
        orgId: mockOrgId,
        githubRepoId: "101",
        fullName: "acme/repo-one",
        defaultBranch: "main",
        isActive: true,
        ingestionStatus: "ready",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "r2222222-2222-2222-2222-222222222222",
        orgId: mockOrgId,
        githubRepoId: "102",
        fullName: "acme/repo-two",
        defaultBranch: "main",
        isActive: true,
        ingestionStatus: "ready",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "r3333333-3333-3333-3333-333333333333",
        orgId: mockOrgId,
        githubRepoId: "103",
        fullName: "acme/repo-three",
        defaultBranch: "develop",
        isActive: true,
        ingestionStatus: "indexing",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
  });

  describe("Helper Stubs (enqueueDisconnectCleanupJob & enqueueRepoCleanupJob)", () => {
    it("enqueueDisconnectCleanupJob logs cleanly as stub for Task 146", async () => {
      const consoleSpy = spyOn(console, "log").mockImplementation(() => {});
      await enqueueDisconnectCleanupJob(mockOrgId);
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it("enqueueRepoCleanupJob logs cleanly and dispatches RepoDisconnectCleanupWorkflow (Task 146)", async () => {
      const consoleSpy = spyOn(console, "log").mockImplementation(() => {});
      const startSpy = spyOn(
        temporalModule,
        "startRepoDisconnectCleanupWorkflow"
      ).mockResolvedValue({} as unknown as import("@temporalio/client").WorkflowHandle);
      await enqueueRepoCleanupJob("r1111111-1111-1111-1111-111111111111");
      expect(consoleSpy).toHaveBeenCalled();
      expect(startSpy).toHaveBeenCalledWith({ repoId: "r1111111-1111-1111-1111-111111111111" });
      consoleSpy.mockRestore();
      startSpy.mockRestore();
    });
  });

  describe("Installation Event Processing Pipeline (handleInstallationEvent)", () => {
    let selectSpy: ReturnType<typeof spyOn>;
    let updateSpy: ReturnType<typeof spyOn>;
    let insertSpy: ReturnType<typeof spyOn>;
    let disconnectSpy: ReturnType<typeof spyOn>;
    let repoCleanupSpy: ReturnType<typeof spyOn>;
    // Queued rows for repos-table existence selects (installation added-flow
    // cross-org/idempotency guard). Each entry is the resolved array for one
    // select call, in order. Defaults to [] when empty.
    let repoSelectQueue: Array<Array<(typeof storedRepos)[number]>>;

    beforeEach(() => {
      repoSelectQueue = [];
      selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: (table: unknown) => ({
          where: (_condition: unknown) => ({
            limit: () => {
              if (table !== orgs) {
                // Repos-table existence check: serve queued rows in order.
                const next = repoSelectQueue.shift();
                return Promise.resolve(next ?? []);
              }
              if (storedOrg.githubInstallationId === mockInstallationId) {
                return Promise.resolve([storedOrg]);
              }
              return Promise.resolve([]);
            },
          }),
        }),
      })) as any);

      updateSpy = spyOn(db, "update").mockImplementation(((table: any) => ({
        set: (updateSet: Record<string, unknown>) => ({
          where: (_cond: unknown) => {
            const isOrgsTable = table && table.name === "orgs";
            if (isOrgsTable || updateSet.githubInstallationId !== undefined) {
              storedOrg = {
                ...storedOrg,
                githubInstallationId:
                  updateSet.githubInstallationId === null
                    ? null
                    : (updateSet.githubInstallationId as string),
                updatedAt: new Date(),
              };
              return {
                returning: () => Promise.resolve([storedOrg]),
              };
            }

            // Repos table update: only rows matching the query predicate change.
            // Mirrors the real query (deleted-flow: isActive=true only).
            const deactivated: typeof storedRepos = [];
            storedRepos = storedRepos.map((r) => {
              if (updateSet.isActive === false && r.isActive) {
                const updated = {
                  ...r,
                  isActive: false,
                  updatedAt: new Date(),
                };
                deactivated.push(updated);
                return updated;
              }
              return r;
            });

            return {
              returning: () => Promise.resolve(deactivated),
            };
          },
        }),
      })) as any);

      insertSpy = spyOn(db, "insert").mockImplementation((() => ({
        values: (val: Record<string, unknown>) => ({
          onConflictDoUpdate: ({ set: updateSet }: { set: Record<string, unknown> }) => {
            const existingIndex = storedRepos.findIndex((r) => r.githubRepoId === val.githubRepoId);
            if (existingIndex >= 0) {
              storedRepos[existingIndex] = {
                ...storedRepos[existingIndex],
                ...updateSet,
                isActive: true,
                updatedAt: new Date(),
              } as any;
            } else {
              const newRepo = {
                id: `new-repo-${val.githubRepoId}`,
                orgId: val.orgId as string,
                githubRepoId: val.githubRepoId as string,
                fullName: val.fullName as string,
                defaultBranch: (val.defaultBranch as string) || "main",
                isActive: true,
                ingestionStatus: "pending" as const,
                createdAt: new Date(),
                updatedAt: new Date(),
              };
              storedRepos.push(newRepo);
            }
            return Promise.resolve();
          },
        }),
      })) as any);

      disconnectSpy = spyOn(installationModule, "enqueueDisconnectCleanupJob").mockResolvedValue();
      repoCleanupSpy = spyOn(installationModule, "enqueueRepoCleanupJob").mockResolvedValue();
    });

    afterEach(() => {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
      insertSpy.mockRestore();
      disconnectSpy.mockRestore();
      repoCleanupSpy.mockRestore();
    });

    it("The Full Uninstall Test: unlinks installation ID, deactivates all 3 repos, and enqueues disconnect cleanup", async () => {
      const uninstallPayload: GitHubInstallationPayload = {
        action: "deleted",
        installation: {
          id: 12345,
          account: { login: "acme-corp" },
        },
      };

      const result = await handleInstallationEvent(uninstallPayload, "installation");

      expect(result.status).toBe("processed");
      expect(result.action).toBe("deleted");
      expect(result.orgId).toBe(mockOrgId);

      // Verify org was unlinked
      expect(storedOrg.githubInstallationId).toBeNull();

      // Verify all 3 repos deactivated
      expect(storedRepos.length).toBe(3);
      expect(storedRepos.every((r) => r.isActive === false)).toBe(true);

      // Verify disconnect cleanup job enqueued
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
      expect(disconnectSpy).toHaveBeenCalledWith(mockOrgId);

      // Verify repo cleanup jobs enqueued for all 3 deactivated repos (Task 146)
      expect(repoCleanupSpy).toHaveBeenCalledTimes(3);
      expect(repoCleanupSpy).toHaveBeenCalledWith("r1111111-1111-1111-1111-111111111111");
      expect(repoCleanupSpy).toHaveBeenCalledWith("r2222222-2222-2222-2222-222222222222");
      expect(repoCleanupSpy).toHaveBeenCalledWith("r3333333-3333-3333-3333-333333333333");
    });

    it("handles installation_repositories.added by upserting new and reactivating existing repos", async () => {
      // First mark repo 101 as inactive
      storedRepos[0].isActive = false;
      // Existence-check selects, in order: 101 (inactive, same org), 201 (absent)
      repoSelectQueue = [[{ ...storedRepos[0] }], []];

      const addedPayload: GitHubInstallationPayload = {
        action: "added",
        installation: {
          id: 12345,
        },
        repositories_added: [
          {
            id: 101, // Existing repo being reactivated
            full_name: "acme/repo-one",
            default_branch: "main",
          },
          {
            id: 201, // Brand new repo
            full_name: "acme/repo-four",
            // missing default_branch to test fallback
          },
        ],
      };

      const result = await handleInstallationEvent(addedPayload, "installation_repositories");

      expect(result.status).toBe("processed");
      expect(result.action).toBe("added");
      expect(result.addedRepoCount).toBe(2);

      // Verify existing repo was re-activated with pending ingestion status
      const repo101 = storedRepos.find((r) => r.githubRepoId === "101");
      expect(repo101?.isActive).toBe(true);
      expect(repo101?.ingestionStatus).toBe("pending");

      // Verify new repo was inserted with fallback default branch 'main'
      const repo201 = storedRepos.find((r) => r.githubRepoId === "201");
      expect(repo201).toBeDefined();
      expect(repo201?.fullName).toBe("acme/repo-four");
      expect(repo201?.defaultBranch).toBe("main");
      expect(repo201?.isActive).toBe(true);
      expect(repo201?.ingestionStatus).toBe("pending");
    });

    it("handles installation_repositories.removed by deactivating target repos and enqueuing cleanup", async () => {
      const deactivatedList: typeof storedRepos = [];
      updateSpy.mockImplementation(((table: any) => ({
        set: (updateSet: Record<string, unknown>) => ({
          where: () => {
            const isOrgsTable = table && table.name === "orgs";
            if (isOrgsTable || updateSet.githubInstallationId !== undefined) {
              return { returning: () => Promise.resolve([storedOrg]) };
            }
            const repo = storedRepos.find((r) => r.isActive);
            if (repo) {
              repo.isActive = false;
              deactivatedList.push(repo);
              return { returning: () => Promise.resolve([repo]) };
            }
            return { returning: () => Promise.resolve([]) };
          },
        }),
      })) as any);

      const removedPayload: GitHubInstallationPayload = {
        action: "removed",
        installation: {
          id: 12345,
        },
        repositories_removed: [
          {
            id: 101,
            full_name: "acme/repo-one",
          },
          {
            id: 102,
            full_name: "acme/repo-two",
          },
        ],
      };

      const result = await handleInstallationEvent(removedPayload, "installation_repositories");

      expect(result.status).toBe("processed");
      expect(result.action).toBe("removed");
      expect(result.removedRepoCount).toBe(2);

      // Verify repo cleanup stub called for each removed repo
      expect(repoCleanupSpy).toHaveBeenCalledTimes(2);
    });

    it("redelivered installation_repositories.added never resets ready repos to pending", async () => {
      // Repo 101 is already active + indexed. Redelivery must leave it alone.
      repoSelectQueue = [[{ ...storedRepos[0] }]];
      insertSpy.mockClear();

      const addedPayload: GitHubInstallationPayload = {
        action: "added",
        installation: { id: 12345 },
        repositories_added: [{ id: 101, full_name: "acme/repo-one", default_branch: "main" }],
      };

      const result = await handleInstallationEvent(addedPayload, "installation_repositories");

      expect(result.status).toBe("processed");
      const repo101 = storedRepos.find((r) => r.githubRepoId === "101");
      expect(repo101?.isActive).toBe(true);
      expect(repo101?.ingestionStatus).toBe("ready");
      expect(insertSpy).not.toHaveBeenCalled();
    });

    it("installation_repositories.added never steals repos owned by another org (409-guard)", async () => {
      repoSelectQueue = [[{ ...storedRepos[0], orgId: "other-org-id" }]];
      insertSpy.mockClear();

      const addedPayload: GitHubInstallationPayload = {
        action: "added",
        installation: { id: 12345 },
        repositories_added: [{ id: 101, full_name: "acme/repo-one", default_branch: "main" }],
      };

      const result = await handleInstallationEvent(addedPayload, "installation_repositories");

      expect(result.status).toBe("processed");
      expect(insertSpy).not.toHaveBeenCalled();
      const repo101 = storedRepos.find((r) => r.githubRepoId === "101");
      expect(repo101?.orgId).toBe(mockOrgId);
    });

    it("redelivered installation.deleted enqueues no duplicate cleanup jobs", async () => {
      const uninstallPayload: GitHubInstallationPayload = {
        action: "deleted",
        installation: { id: 12345, account: { login: "acme-corp" } },
      };

      const first = await handleInstallationEvent(uninstallPayload, "installation");
      expect(first.status).toBe("processed");
      expect(repoCleanupSpy).toHaveBeenCalledTimes(3);

      // Simulate the org already unlinked + repos already inactive (redelivery
      // with a fresh delivery ID): second run must be a no-op for cleanup.
      storedOrg.githubInstallationId = mockInstallationId;
      const second = await handleInstallationEvent(uninstallPayload, "installation");
      expect(second.status).toBe("processed");
      expect(repoCleanupSpy).toHaveBeenCalledTimes(3);
    });

    it("ignores installation.created event safely (handled via OAuth redirect flow)", async () => {
      const createdPayload: GitHubInstallationPayload = {
        action: "created",
        installation: {
          id: 12345,
        },
      };

      const result = await handleInstallationEvent(createdPayload, "installation");

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("OAuth redirect");
      expect(updateSpy).not.toHaveBeenCalled();
      expect(insertSpy).not.toHaveBeenCalled();
    });

    it("gracefully aborts when organization with installation ID is not found in database", async () => {
      selectSpy.mockImplementationOnce((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      })) as any);

      const unknownInstallationPayload: GitHubInstallationPayload = {
        action: "deleted",
        installation: {
          id: 9999999, // Unmatched
        },
      };

      const result = await handleInstallationEvent(unknownInstallationPayload, "installation");

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("not found in database");
      expect(disconnectSpy).not.toHaveBeenCalled();
    });

    it("safely ignores payload missing installation information", async () => {
      const invalidPayload = {
        action: "deleted",
      } as unknown as GitHubInstallationPayload;

      const result = await handleInstallationEvent(invalidPayload, "installation");

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("Missing installation information");
    });

    it("safely handles empty repositories_added or repositories_removed arrays", async () => {
      const emptyAddedPayload: GitHubInstallationPayload = {
        action: "added",
        installation: { id: 12345 },
        repositories_added: [],
      };

      const resultAdded = await handleInstallationEvent(
        emptyAddedPayload,
        "installation_repositories"
      );
      expect(resultAdded.status).toBe("ignored");
      expect(resultAdded.reason).toContain("No repositories listed");

      const emptyRemovedPayload: GitHubInstallationPayload = {
        action: "removed",
        installation: { id: 12345 },
        repositories_removed: [],
      };

      const resultRemoved = await handleInstallationEvent(
        emptyRemovedPayload,
        "installation_repositories"
      );
      expect(resultRemoved.status).toBe("ignored");
      expect(resultRemoved.reason).toContain("No repositories listed");
    });

    it("Fail-Closed Security: gracefully handles database lookup and update errors without throwing", async () => {
      // 1. Lookup error
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.reject(new Error("Database connection lost")),
          }),
        }),
      })) as any);

      const payload: GitHubInstallationPayload = {
        action: "deleted",
        installation: { id: 12345 },
      };

      const lookupErrorResult = await handleInstallationEvent(payload, "installation");
      expect(lookupErrorResult.status).toBe("error");
      expect(lookupErrorResult.reason).toContain("Database error during organization lookup");

      // 2. Update error during deletion
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([storedOrg]),
          }),
        }),
      })) as any);

      updateSpy.mockImplementation((() => ({
        set: () => ({
          where: () => Promise.reject(new Error("Update failed on orgs")),
        }),
      })) as any);

      const updateErrorResult = await handleInstallationEvent(payload, "installation");
      expect(updateErrorResult.status).toBe("error");
      expect(updateErrorResult.reason).toContain(
        "Database error during installation deletion processing"
      );
    });
  });

  describe("Integration with processWebhookAsync Router", () => {
    it("dispatches installation and installation_repositories events to handleInstallationEvent", async () => {
      const handleInstallationSpy = spyOn(
        installationModule,
        "handleInstallationEvent"
      ).mockResolvedValue({
        status: "processed",
        orgId: mockOrgId,
        action: "deleted",
      });

      const installationPayload = {
        action: "deleted",
        installation: { id: 12345 },
      };

      await processWebhookAsync("installation", installationPayload, "deliv-inst-1");

      expect(handleInstallationSpy).toHaveBeenCalledWith(
        expect.objectContaining({ action: "deleted" }),
        "installation"
      );

      const reposPayload = {
        action: "added",
        installation: { id: 12345 },
        repositories_added: [{ id: 101, full_name: "acme/repo-one" }],
      };

      await processWebhookAsync("installation_repositories", reposPayload, "deliv-inst-2");

      expect(handleInstallationSpy).toHaveBeenCalledWith(
        expect.objectContaining({ action: "added" }),
        "installation_repositories"
      );

      handleInstallationSpy.mockRestore();
    });
  });
});
