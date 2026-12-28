import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { db, runs } from "../src/db";
import {
  handlePushEvent,
  isDocsDriftCandidate,
  type GitHubPushPayload,
} from "../src/lib/webhooks/push";
import * as temporalModule from "../src/lib/temporal";
import { mockUnavailableTemporal } from "./setup/unavailable-temporal";

mockUnavailableTemporal();

describe("Task 190: Docs drift refresh on push", () => {
  describe("isDocsDriftCandidate", () => {
    it("flags code changes on the default branch", () => {
      expect(
        isDocsDriftCandidate({
          ref: "refs/heads/main",
          defaultBranch: "main",
          added: ["src/api/users.ts"],
          modified: [],
          removed: [],
        })
      ).toBe(true);
    });

    it("rejects pushes to non-default branches", () => {
      expect(
        isDocsDriftCandidate({
          ref: "refs/heads/feat/x",
          defaultBranch: "main",
          added: ["src/api/users.ts"],
          modified: [],
          removed: [],
        })
      ).toBe(false);
    });

    it("rejects docs-only change sets (own docs PRs must not retrigger)", () => {
      expect(
        isDocsDriftCandidate({
          ref: "refs/heads/main",
          defaultBranch: "main",
          added: ["README.md"],
          modified: ["docs/guide.mdx"],
          removed: [],
        })
      ).toBe(false);
    });

    it("rejects removal-only pushes", () => {
      expect(
        isDocsDriftCandidate({
          ref: "refs/heads/main",
          defaultBranch: "main",
          added: [],
          modified: [],
          removed: ["src/old.ts"],
        })
      ).toBe(false);
    });

    it("rejects empty change sets", () => {
      expect(
        isDocsDriftCandidate({
          ref: "refs/heads/main",
          defaultBranch: "main",
          added: [],
          modified: [],
          removed: [],
        })
      ).toBe(false);
    });
  });

  describe("push -> docs refresh dispatch", () => {
    const mockRepoId = "c1111111-1111-1111-1111-111111111111";
    const mockActiveRepo = {
      id: mockRepoId,
      orgId: "b1111111-1111-1111-1111-111111111111",
      githubRepoId: "987654321",
      fullName: "acme-corp/project-brain",
      defaultBranch: "main",
      isActive: true,
      ingestionStatus: "pending" as const,
      testCommand: null,
      lintCommand: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    let selectSpy: ReturnType<typeof spyOn>;
    let docsSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
      selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: (tbl: unknown) => ({
          where: () => ({
            limit: () => Promise.resolve(tbl === runs ? [] : [mockActiveRepo]),
          }),
        }),
      })) as any);
      docsSpy = spyOn(temporalModule, "startDocsRefreshWorkflow").mockResolvedValue({
        workflowId: `docs-refresh-${mockRepoId}`,
        result: async () => ({ status: "queued" }),
      } as any);
    });

    afterEach(() => {
      selectSpy.mockRestore();
      docsSpy.mockRestore();
    });

    function codePush(): GitHubPushPayload {
      return {
        ref: "refs/heads/main",
        before: "0000000000000000000000000000000000000001",
        after: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        commits: [{ id: "c1", added: ["src/api/users.ts"], modified: ["src/index.ts"] }],
      };
    }

    it("dispatches docs refresh for code pushes to the default branch", async () => {
      const result = await handlePushEvent(codePush());

      expect(result.status).toBe("processed");
      expect(docsSpy).toHaveBeenCalledTimes(1);
      expect(docsSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          repoId: mockRepoId,
          repoFullName: "acme-corp/project-brain",
          commitSha: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
          branch: "main",
        })
      );
    });

    it("skips docs refresh for docs-only pushes", async () => {
      const payload = codePush();
      payload.commits = [{ id: "c1", added: ["README.md"], modified: ["docs/guide.md"] }];

      const result = await handlePushEvent(payload);

      expect(result.status).toBe("processed");
      expect(docsSpy).not.toHaveBeenCalled();
    });

    it("never fails the push event when docs dispatch throws", async () => {
      docsSpy.mockRestore();
      docsSpy = spyOn(temporalModule, "startDocsRefreshWorkflow").mockRejectedValue(
        new Error("Temporal down")
      );

      const result = await handlePushEvent(codePush());

      expect(result.status).toBe("processed");
    });
  });

  describe("startDocsRefreshWorkflow", () => {
    it("uses deterministic docs-refresh-{repoId} workflow IDs", async () => {
      const handle = await temporalModule.startDocsRefreshWorkflow({
        repoId: "repo-123",
        orgId: "org-123",
        repoFullName: "acme/repo",
        commitSha: "6dcb09b5b57875f334f61aebed695e2e4193db5e",
      });

      expect(handle.workflowId).toBe("docs-refresh-repo-123");
    });
  });
});
