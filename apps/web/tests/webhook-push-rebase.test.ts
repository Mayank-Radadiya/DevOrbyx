import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { db, runs } from "../src/db";
import {
  dispatchAutoRebase,
  findActiveRunBranches,
  handlePushEvent,
  type GitHubPushPayload,
} from "../src/lib/webhooks/push";
import * as temporalModule from "../src/lib/temporal";
import { mockUnavailableTemporal } from "./setup/unavailable-temporal";

mockUnavailableTemporal();

describe("Task 183: Auto-rebase on base branch movement", () => {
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

  const mockRunRows = [
    { runId: "run-1", branchName: "devorbyx/fix-a", prNumber: 11 },
    { runId: "run-2", branchName: "devorbyx/fix-b", prNumber: 12 },
  ];

  function mockDbSelect(runRows: unknown[] = mockRunRows) {
    return spyOn(db, "select").mockImplementation((() => ({
      from: (tbl: unknown) => ({
        where: () => ({
          limit: () => Promise.resolve(tbl === runs ? runRows : [mockActiveRepo]),
        }),
      }),
    })) as any);
  }

  describe("findActiveRunBranches", () => {
    let selectSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
      selectSpy = mockDbSelect();
    });

    afterEach(() => {
      selectSpy.mockRestore();
    });

    it("returns branches for runs in executing / awaiting_approval / pr_opened with branch + PR", async () => {
      const branches = await findActiveRunBranches(mockRepoId);
      expect(branches).toEqual(mockRunRows);
    });

    it("returns empty when no active runs exist", async () => {
      selectSpy.mockRestore();
      selectSpy = mockDbSelect([]);
      expect(await findActiveRunBranches(mockRepoId)).toEqual([]);
    });

    it("drops rows missing branchName or prNumber", async () => {
      selectSpy.mockRestore();
      selectSpy = mockDbSelect([
        { runId: "run-1", branchName: "devorbyx/fix-a", prNumber: 11 },
        { runId: "run-2", branchName: null, prNumber: 12 },
        { runId: "run-3", branchName: "devorbyx/fix-c", prNumber: null },
      ]);
      expect(await findActiveRunBranches(mockRepoId)).toEqual([
        { runId: "run-1", branchName: "devorbyx/fix-a", prNumber: 11 },
      ]);
    });
  });

  describe("dispatchAutoRebase", () => {
    let selectSpy: ReturnType<typeof spyOn>;
    let rebaseSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
      selectSpy = mockDbSelect();
      rebaseSpy = spyOn(temporalModule, "startRebaseWorkflow").mockResolvedValue({
        workflowId: "rebase-run-1-abc",
        result: async () => ({ status: "updated" }),
      } as any);
    });

    afterEach(() => {
      selectSpy.mockRestore();
      rebaseSpy.mockRestore();
    });

    it("dispatches one workflow per active branch with stagger indexes", async () => {
      const result = await dispatchAutoRebase({
        repoId: mockRepoId,
        orgId: mockActiveRepo.orgId,
        repoFullName: mockActiveRepo.fullName,
        baseSha: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
        installationId: 445566,
      });

      expect(result).toEqual({ dispatched: 2, skipped: 0 });
      expect(rebaseSpy).toHaveBeenCalledTimes(2);
      expect(rebaseSpy).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          runId: "run-1",
          branchName: "devorbyx/fix-a",
          prNumber: 11,
          staggerIndex: 0,
          installationId: 445566,
        })
      );
      expect(rebaseSpy).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ runId: "run-2", staggerIndex: 1 })
      );
    });

    it("no-ops without dispatching when no active branches exist", async () => {
      selectSpy.mockRestore();
      selectSpy = mockDbSelect([]);

      const result = await dispatchAutoRebase({
        repoId: mockRepoId,
        orgId: mockActiveRepo.orgId,
        repoFullName: mockActiveRepo.fullName,
        baseSha: "abc123",
      });

      expect(result).toEqual({ dispatched: 0, skipped: 0 });
      expect(rebaseSpy).not.toHaveBeenCalled();
    });

    it("counts per-run dispatch failures without throwing", async () => {
      rebaseSpy.mockRestore();
      rebaseSpy = spyOn(temporalModule, "startRebaseWorkflow").mockImplementation(async (opts) => {
        if (opts.runId === "run-1") throw new Error("Temporal unavailable");
        return { workflowId: "rebase-run-2-abc", result: async () => ({}) } as any;
      });

      const result = await dispatchAutoRebase({
        repoId: mockRepoId,
        orgId: mockActiveRepo.orgId,
        repoFullName: mockActiveRepo.fullName,
        baseSha: "abc123",
      });

      expect(result).toEqual({ dispatched: 1, skipped: 1 });
    });

    it("returns zeros when the branch lookup fails", async () => {
      selectSpy.mockRestore();
      selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.reject(new Error("DB down")),
          }),
        }),
      })) as any);

      const result = await dispatchAutoRebase({
        repoId: mockRepoId,
        orgId: mockActiveRepo.orgId,
        repoFullName: mockActiveRepo.fullName,
        baseSha: "abc123",
      });

      expect(result).toEqual({ dispatched: 0, skipped: 0 });
      expect(rebaseSpy).not.toHaveBeenCalled();
    });
  });

  describe("Base Movement Trigger Test (push -> rebase dispatch)", () => {
    let selectSpy: ReturnType<typeof spyOn>;
    let rebaseSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
      selectSpy = mockDbSelect();
      rebaseSpy = spyOn(temporalModule, "startRebaseWorkflow").mockResolvedValue({
        workflowId: "rebase-run-1-abc",
        result: async () => ({ status: "updated" }),
      } as any);
    });

    afterEach(() => {
      selectSpy.mockRestore();
      rebaseSpy.mockRestore();
    });

    it("push to refs/heads/main queries open AI branches and dispatches rebase", async () => {
      const payload: GitHubPushPayload = {
        ref: "refs/heads/main",
        before: "0000000000000000000000000000000000000001",
        after: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [{ id: "c1", added: ["src/index.ts"] }],
      };

      const result = await handlePushEvent(payload);

      expect(result.status).toBe("processed");
      expect(rebaseSpy).toHaveBeenCalledTimes(2);
      expect(rebaseSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          repoId: mockRepoId,
          repoFullName: "acme-corp/project-brain",
          baseSha: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
        })
      );
    });

    it("push to a feature branch never dispatches rebase", async () => {
      const payload: GitHubPushPayload = {
        ref: "refs/heads/feat/something",
        after: "commit_feature",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [{ id: "c1", added: ["src/index.ts"] }],
      };

      const result = await handlePushEvent(payload);

      expect(result.status).toBe("ignored");
      expect(rebaseSpy).not.toHaveBeenCalled();
    });
  });

  describe("startRebaseWorkflow", () => {
    it("uses deterministic rebase-{runId}-{shortSha} workflow IDs", async () => {
      const handle = await temporalModule.startRebaseWorkflow({
        runId: "run-abc",
        repoId: mockRepoId,
        orgId: mockActiveRepo.orgId,
        repoFullName: mockActiveRepo.fullName,
        branchName: "devorbyx/fix-a",
        prNumber: 11,
        baseSha: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
      });

      expect(handle.workflowId).toBe("rebase-run-abc-6dcb09b5b578");
    });
  });
});
