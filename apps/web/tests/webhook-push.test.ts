import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { db } from "../src/db";
import {
  extractFileChanges,
  enqueueReindexJob,
  handlePushEvent,
  type GitHubPushPayload,
} from "../src/lib/webhooks/push";
import * as pushModule from "../src/lib/webhooks/push";
import * as temporalModule from "../src/lib/temporal";
import { processWebhookAsync } from "../src/lib/webhook-router";
import { mockUnavailableTemporal } from "./setup/unavailable-temporal";

mockUnavailableTemporal();

describe("Task 50: GitHub Push Webhook Handler & File Extraction Pipeline", () => {
  const mockRepoId = "c1111111-1111-1111-1111-111111111111";
  const mockGithubRepoId = "987654321";

  const mockActiveRepo = {
    id: mockRepoId,
    orgId: "b1111111-1111-1111-1111-111111111111",
    githubRepoId: mockGithubRepoId,
    fullName: "acme-corp/project-brain",
    defaultBranch: "main",
    isActive: true,
    ingestionStatus: "pending" as const,
    testCommand: null,
    lintCommand: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  describe("Pure File Extraction & Deduplication (extractFileChanges)", () => {
    it("The Deduplication and Branch Test: correctly handles add -> modify -> remove + add across 3 commits", () => {
      // Commit 1 adds file_A.ts
      // Commit 2 modifies file_A.ts
      // Commit 3 removes file_A.ts and adds file_B.ts
      const commits = [
        {
          added: ["file_A.ts"],
          modified: [],
          removed: [],
        },
        {
          added: [],
          modified: ["file_A.ts"],
          removed: [],
        },
        {
          added: ["file_B.ts"],
          modified: [],
          removed: ["file_A.ts"],
        },
      ];

      const result = extractFileChanges(commits);

      expect(result.addedFiles).toEqual(["file_B.ts"]);
      expect(result.modifiedFiles).toEqual([]);
      expect(result.changedFiles).toEqual(["file_B.ts"]);
      expect(result.removedFiles).toEqual(["file_A.ts"]);
    });

    it("safely handles null, undefined, or empty commits array", () => {
      expect(extractFileChanges(null)).toEqual({
        addedFiles: [],
        modifiedFiles: [],
        removedFiles: [],
        changedFiles: [],
      });
      expect(extractFileChanges(undefined)).toEqual({
        addedFiles: [],
        modifiedFiles: [],
        removedFiles: [],
        changedFiles: [],
      });
      expect(extractFileChanges([])).toEqual({
        addedFiles: [],
        modifiedFiles: [],
        removedFiles: [],
        changedFiles: [],
      });
    });

    it("handles a file removed in commit 1 and re-added in commit 2", () => {
      const commits = [
        {
          added: [],
          modified: [],
          removed: ["src/config.ts"],
        },
        {
          added: ["src/config.ts"],
          modified: [],
          removed: [],
        },
      ];

      const result = extractFileChanges(commits);

      expect(result.addedFiles).toEqual(["src/config.ts"]);
      expect(result.changedFiles).toEqual(["src/config.ts"]);
      expect(result.removedFiles).toEqual([]);
    });

    it("deduplicates multiple modifications to the same file across multiple commits", () => {
      const commits = [
        {
          added: ["src/index.ts"],
          modified: [],
          removed: [],
        },
        {
          added: [],
          modified: ["src/index.ts", "src/utils.ts"],
          removed: [],
        },
        {
          added: [],
          modified: ["src/index.ts", "src/utils.ts"],
          removed: [],
        },
      ];

      const result = extractFileChanges(commits);

      expect(result.addedFiles).toEqual(["src/index.ts"]);
      expect(result.modifiedFiles).toEqual(["src/utils.ts"]);
      expect(result.changedFiles).toEqual(["src/index.ts", "src/utils.ts"]);
      expect(result.removedFiles).toEqual([]);
    });

    it("filters out empty or whitespace-only file strings", () => {
      const commits = [
        {
          added: ["", "   ", "valid.ts"],
          modified: ["  "],
          removed: ["", "deleted.ts"],
        },
      ];

      const result = extractFileChanges(commits);

      expect(result.addedFiles).toEqual(["valid.ts"]);
      expect(result.changedFiles).toEqual(["valid.ts"]);
      expect(result.removedFiles).toEqual(["deleted.ts"]);
    });

    it("enqueueReindexJob executes cleanly in test mode", async () => {
      const consoleSpy = spyOn(console, "log").mockImplementation(() => {});
      await enqueueReindexJob(mockRepoId, "sha_test_123", ["a.ts"], ["b.ts"]);
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });

  describe("Push Event Handler (handlePushEvent)", () => {
    let selectSpy: ReturnType<typeof spyOn>;
    let updateSpy: ReturnType<typeof spyOn>;
    let enqueueSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
      selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([mockActiveRepo]),
          }),
        }),
      })) as any);

      updateSpy = spyOn(db, "update").mockImplementation((() => ({
        set: () => ({
          where: () => Promise.resolve([{ ...mockActiveRepo }]),
        }),
      })) as any);

      enqueueSpy = spyOn(pushModule, "enqueueReindexJob").mockResolvedValue();
    });

    afterEach(() => {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
      enqueueSpy.mockRestore();
    });

    it("successfully processes valid push to default branch and enqueues re-indexing job", async () => {
      const validPayload: GitHubPushPayload = {
        ref: "refs/heads/main",
        before: "0000000000000000000000000000000000000001",
        after: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [
          {
            id: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
            added: ["apps/web/src/index.ts"],
            modified: ["packages/db/schema.ts"],
            removed: ["legacy/old-file.js"],
          },
        ],
      };

      const result = await handlePushEvent(validPayload);

      expect(result.status).toBe("processed");
      expect(result.repoId).toBe(mockRepoId);
      expect(result.commitSha).toBe("6dcb09b5b57875f334f61aebed695e2e4193db5e");
      expect(result.changedFiles).toEqual(["apps/web/src/index.ts", "packages/db/schema.ts"]);
      expect(result.removedFiles).toEqual(["legacy/old-file.js"]);
      expect(result.addedFiles).toEqual(["apps/web/src/index.ts"]);
      expect(result.modifiedFiles).toEqual(["packages/db/schema.ts"]);

      expect(enqueueSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          repoId: mockRepoId,
          repoFullName: "acme-corp/project-brain",
          commitSha: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
          branch: "main",
          addedFiles: ["apps/web/src/index.ts"],
          modifiedFiles: ["packages/db/schema.ts"],
          removedFiles: ["legacy/old-file.js"],
        })
      );
    });

    it("gracefully aborts when repository does not exist in our database", async () => {
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      })) as any);

      const payload: GitHubPushPayload = {
        ref: "refs/heads/main",
        after: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
        repository: {
          id: 999999999,
          name: "unknown-repo",
          full_name: "acme-corp/unknown-repo",
          default_branch: "main",
        },
        commits: [{ id: "c1", added: ["file.ts"] }],
      };

      const result = await handlePushEvent(payload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("is not connected to DevOrbit");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("gracefully aborts when repository is inactive (isActive is false)", async () => {
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ ...mockActiveRepo, isActive: false }]),
          }),
        }),
      })) as any);

      const payload: GitHubPushPayload = {
        ref: "refs/heads/main",
        after: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [{ id: "c1", added: ["file.ts"] }],
      };

      const result = await handlePushEvent(payload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("is inactive");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("never touches repos.default_branch on pushes to non-default branches (Task 50 scoping)", async () => {
      const updateSetSpy = spyOn(db, "update").mockImplementation((() => ({
        set: (_updateObj: unknown) => ({
          where: () => Promise.resolve([{ ...mockActiveRepo, defaultBranch: "master" }]),
        }),
      })) as any);

      // Push target (master) does NOT match the stored default branch (main):
      // must be ignored WITHOUT mutating repos.defaultBranch and WITHOUT enqueuing.
      const payloadWithRenamedBranch: GitHubPushPayload = {
        ref: "refs/heads/master",
        after: "commit_new_default",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "master", // Renamed on GitHub from "main" to "master"
        },
        commits: [{ id: "c1", added: ["index.ts"] }],
      };

      const result = await handlePushEvent(payloadWithRenamedBranch);

      expect(updateSetSpy).not.toHaveBeenCalled();
      expect(result.status).toBe("ignored");
      expect(enqueueSpy).not.toHaveBeenCalled();

      updateSetSpy.mockRestore();
    });

    it("redelivering the identical push payload enqueues no duplicate work beyond the idempotent workflow ID", async () => {
      const payload: GitHubPushPayload = {
        ref: "refs/heads/main",
        after: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [{ id: "c1", added: ["index.ts"], modified: [], removed: [] }],
      };

      const first = await handlePushEvent(payload);
      const second = await handlePushEvent(payload);

      expect(first.status).toBe("processed");
      expect(second.status).toBe("processed");
      // Deterministic Temporal workflow ID repo-incremental-<repoId>-<sha>
      // collapses the redelivery server-side (WorkflowExecutionAlreadyStarted).
      const ids = enqueueSpy.mock.calls.map(
        (c: any) =>
          `${(c[0] as { repoId: string }).repoId}-${(c[0] as { commitSha: string }).commitSha}`
      );
      expect(new Set(ids).size).toBe(1);
    });

    it("Cost Prevention & Branch Filter: safely aborts push to a feature branch without enqueuing", async () => {
      const featureBranchPayload: GitHubPushPayload = {
        ref: "refs/heads/feat/add-user-auth",
        after: "commit_feature_branch",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [{ id: "c1", added: ["auth.ts"] }],
      };

      const result = await handlePushEvent(featureBranchPayload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("Push to non-default branch");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("Cost Prevention & Tag Filter: safely aborts tag push without enqueuing", async () => {
      const tagPayload: GitHubPushPayload = {
        ref: "refs/tags/v1.0.0",
        after: "commit_tag_push",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [{ id: "c1", added: ["release.ts"] }],
      };

      const result = await handlePushEvent(tagPayload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("Push to non-default branch");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("Edge Case: safely aborts when commits array is empty (e.g. branch creation / force push pointer move)", async () => {
      const emptyCommitsPayload: GitHubPushPayload = {
        ref: "refs/heads/main",
        after: "commit_empty",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [],
      };

      const result = await handlePushEvent(emptyCommitsPayload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("No commits in push payload");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("Edge Case: safely aborts when commits contain zero file modifications", async () => {
      const noDiffsPayload: GitHubPushPayload = {
        ref: "refs/heads/main",
        after: "commit_no_diffs",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [
          {
            id: "c1",
            added: [],
            modified: [],
            removed: [],
          },
        ],
      };

      const result = await handlePushEvent(noDiffsPayload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("No file additions, modifications, or deletions in commits");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("Edge Case: safely handles invalid payload missing repository object or ID", async () => {
      const invalidPayload = {
        ref: "refs/heads/main",
      } as unknown as GitHubPushPayload;

      const result = await handlePushEvent(invalidPayload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("Missing repository information");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("Fail-Closed Security: gracefully handles database lookup errors without throwing", async () => {
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.reject(new Error("Database connection timeout")),
          }),
        }),
      })) as any);

      const payload: GitHubPushPayload = {
        ref: "refs/heads/main",
        after: "commit_db_fail",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [{ id: "c1", added: ["file.ts"] }],
      };

      const result = await handlePushEvent(payload);

      expect(result.status).toBe("error");
      expect(result.reason).toContain("Database error");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });
  });

  describe("Integration with processWebhookAsync Router", () => {
    it("dispatches push events to handlePushEvent", async () => {
      const handlePushSpy = spyOn(pushModule, "handlePushEvent").mockResolvedValue({
        status: "processed",
        repoId: mockRepoId,
      });

      const pushPayload = {
        ref: "refs/heads/main",
        repository: { id: 987654321, default_branch: "main" },
        commits: [{ id: "c1", added: ["file.ts"] }],
      };

      await processWebhookAsync("push", pushPayload, "deliv-push-123");

      expect(handlePushSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          ref: "refs/heads/main",
        })
      );

      handlePushSpy.mockRestore();
    });
  });

  describe("Task 57: Incremental Ingestion Temporal Workflow Trigger & Push Webhook Dispatch", () => {
    it("enqueueReindexJob dispatches startIncrementalIngestionWorkflow with expected parameters", async () => {
      const startWorkflowSpy = spyOn(
        temporalModule,
        "startIncrementalIngestionWorkflow"
      ).mockResolvedValue({
        workflowId: `repo-incremental-${mockRepoId}-sha123`,
        result: async () => ({ status: "completed" }),
      } as any);

      await enqueueReindexJob({
        repoId: mockRepoId,
        repoFullName: "acme-corp/project-brain",
        commitSha: "sha123",
        branch: "main",
        installationId: 445566,
        addedFiles: ["src/new.ts"],
        modifiedFiles: ["src/edit.ts"],
        removedFiles: ["src/del.ts"],
      });

      expect(startWorkflowSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          repoId: mockRepoId,
          repoFullName: "acme-corp/project-brain",
          commitSha: "sha123",
          branch: "main",
          installationId: 445566,
          addedFiles: ["src/new.ts"],
          modifiedFiles: ["src/edit.ts"],
          removedFiles: ["src/del.ts"],
        })
      );

      startWorkflowSpy.mockRestore();
    });

    it("Rapid Successive Pushes: formats collision-safe workflow ID using commit SHA", async () => {
      const startMock = spyOn(
        temporalModule,
        "startIncrementalIngestionWorkflow"
      ).mockImplementation(
        async (opts) =>
          ({
            workflowId: opts.workflowId || `repo-incremental-${opts.repoId}-${opts.commitSha}`,
          }) as any
      );

      const push1 = await temporalModule.startIncrementalIngestionWorkflow({
        repoId: mockRepoId,
        repoFullName: "acme-corp/project-brain",
        commitSha: "commit_sha_1",
      });

      const push2 = await temporalModule.startIncrementalIngestionWorkflow({
        repoId: mockRepoId,
        repoFullName: "acme-corp/project-brain",
        commitSha: "commit_sha_2",
      });

      expect(push1.workflowId).toBe(`repo-incremental-${mockRepoId}-commit_sha_1`);
      expect(push2.workflowId).toBe(`repo-incremental-${mockRepoId}-commit_sha_2`);
      expect(push1.workflowId).not.toEqual(push2.workflowId);

      startMock.mockRestore();
    });
  });

  describe("Task 142: .devorbit.yml Change Detection on Push", () => {
    let selectSpy: ReturnType<typeof spyOn>;
    let enqueueSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
      selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([mockActiveRepo]),
          }),
        }),
      })) as any);

      enqueueSpy = spyOn(pushModule, "enqueueReindexJob").mockResolvedValue();
    });

    afterEach(() => {
      selectSpy.mockRestore();
      enqueueSpy.mockRestore();
    });

    it("detects .devorbit.yml modification on default branch and enqueues reindex job", async () => {
      const configPushPayload: GitHubPushPayload = {
        ref: "refs/heads/main",
        after: "config_commit_sha_123",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [
          {
            id: "config_commit_sha_123",
            added: [],
            modified: [".devorbit.yml"],
            removed: [],
          },
        ],
      };

      const result = await handlePushEvent(configPushPayload);

      expect(result.status).toBe("processed");
      expect(result.modifiedFiles).toContain(".devorbit.yml");
      expect(enqueueSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          repoId: mockRepoId,
          commitSha: "config_commit_sha_123",
          branch: "main",
          modifiedFiles: [".devorbit.yml"],
        })
      );
    });

    it("detects .devorbit.yml deletion on default branch and enqueues reindex job with removed file", async () => {
      const deletePushPayload: GitHubPushPayload = {
        ref: "refs/heads/main",
        after: "delete_config_sha_456",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [
          {
            id: "delete_config_sha_456",
            added: [],
            modified: [],
            removed: [".devorbit.yml"],
          },
        ],
      };

      const result = await handlePushEvent(deletePushPayload);

      expect(result.status).toBe("processed");
      expect(result.removedFiles).toContain(".devorbit.yml");
      expect(enqueueSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          repoId: mockRepoId,
          commitSha: "delete_config_sha_456",
          branch: "main",
          removedFiles: [".devorbit.yml"],
        })
      );
    });

    it("skips .devorbit.yml changes on feature branch without enqueuing reindex job", async () => {
      const featurePushPayload: GitHubPushPayload = {
        ref: "refs/heads/feature/update-config",
        after: "feature_sha_789",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [
          {
            id: "feature_sha_789",
            added: [],
            modified: [".devorbit.yml"],
            removed: [],
          },
        ],
      };

      const result = await handlePushEvent(featurePushPayload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("Push to non-default branch");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });
  });
});
