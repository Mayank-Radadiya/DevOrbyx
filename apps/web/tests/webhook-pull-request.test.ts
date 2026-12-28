import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { db } from "../src/db";
import {
  handlePullRequestEvent,
  enqueuePRReviewJob,
  type GitHubPullRequestPayload,
} from "../src/lib/webhooks/pull_request";
import * as pullRequestModule from "../src/lib/webhooks/pull_request";
import * as temporalModule from "../src/lib/temporal";
import { processWebhookAsync } from "../src/lib/webhook-router";
import { mockUnavailableTemporal } from "./setup/unavailable-temporal";

mockUnavailableTemporal();

describe("Task 63: GitHub Pull Request Webhook Handler & Temporal Dispatch Suite", () => {
  const mockRepoId = "c1111111-1111-1111-1111-111111111111";
  const mockOrgId = "b1111111-1111-1111-1111-111111111111";
  const mockGithubRepoId = "987654321";

  const mockActiveRepo = {
    id: mockRepoId,
    orgId: mockOrgId,
    githubRepoId: mockGithubRepoId,
    fullName: "acme-corp/project-brain",
    defaultBranch: "main",
    isActive: true,
    aiIssueTriageEnabled: true,
    aiPrReviewEnabled: true,
    ingestionStatus: "ready" as const,
    testCommand: null,
    lintCommand: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  let selectSpy: ReturnType<typeof spyOn>;
  let enqueueSpy: ReturnType<typeof spyOn>;
  let startWorkflowSpy: ReturnType<typeof spyOn>;
  let txSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([mockActiveRepo]),
        }),
      }),
    })) as any);

    txSpy = spyOn(db, "transaction").mockImplementation(async (cb: any) => {
      const fakeTx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ id: mockOrgId, plan: "pro" }]),
              for: () =>
                Promise.resolve([
                  {
                    id: "usage_1",
                    orgId: mockOrgId,
                    activeRepos: 1,
                    monthlyPrReviews: 0,
                    monthlyChatQueries: 0,
                    billingCycleStart: new Date(),
                  },
                ]),
            }),
          }),
        }),
        insert: () => ({
          values: () => ({
            onConflictDoNothing: () => ({
              returning: () => Promise.resolve([]),
            }),
            returning: () => Promise.resolve([{ id: "usage_1" }]),
          }),
        }),
        update: () => ({
          set: () => ({
            where: () => ({
              returning: () =>
                Promise.resolve([
                  {
                    id: "usage_1",
                    orgId: mockOrgId,
                    activeRepos: 1,
                    monthlyPrReviews: 1,
                    monthlyChatQueries: 0,
                    billingCycleStart: new Date(),
                  },
                ]),
            }),
          }),
        }),
      };
      return cb(fakeTx);
    });

    enqueueSpy = spyOn(pullRequestModule, "enqueuePRReviewJob").mockResolvedValue();
    startWorkflowSpy = spyOn(temporalModule, "startPRReviewWorkflow").mockResolvedValue({
      workflowId: `pr-review-${mockRepoId}-42`,
      result: async () => ({ status: "completed" }),
    } as any);
  });

  afterEach(() => {
    selectSpy?.mockRestore();
    enqueueSpy?.mockRestore();
    startWorkflowSpy?.mockRestore();
    txSpy?.mockRestore();
  });

  describe("Pull Request Event Filtering & Validation", () => {
    it("successfully processes 'opened' action and dispatches PRReviewWorkflow", async () => {
      const payload: GitHubPullRequestPayload = {
        action: "opened",
        number: 42,
        pull_request: {
          id: 10001,
          number: 42,
          state: "open",
          title: "feat(auth): add OAuth2 provider support",
          body: "Implements GitHub OAuth2 login flow.",
          head: {
            sha: "headsha12345678",
            ref: "feat/oauth2",
          },
          base: {
            sha: "basesha12345678",
            ref: "main",
          },
          user: {
            login: "developer-alex",
          },
        },
        repository: {
          id: mockGithubRepoId,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        installation: {
          id: 555666,
        },
      };

      const result = await handlePullRequestEvent(payload);

      expect(result.status).toBe("processed");
      expect(result.repoId).toBe(mockRepoId);
      expect(result.orgId).toBe(mockOrgId);
      expect(result.prNumber).toBe(42);
      expect(result.headSha).toBe("headsha12345678");
      expect(result.action).toBe("opened");

      expect(enqueueSpy).toHaveBeenCalledWith({
        repoId: mockRepoId,
        orgId: mockOrgId,
        prNumber: 42,
        headSha: "headsha12345678",
        repoFullName: "acme-corp/project-brain",
        prTitle: "feat(auth): add OAuth2 provider support",
        prBody: "Implements GitHub OAuth2 login flow.",
        baseRef: "main",
        headRef: "feat/oauth2",
        installationId: 555666,
      });
    });

    it("successfully processes 'synchronize' action (new commits pushed) and dispatches PRReviewWorkflow", async () => {
      const payload: GitHubPullRequestPayload = {
        action: "synchronize",
        number: 42,
        before: "oldsha11111111",
        after: "newsha22222222",
        pull_request: {
          id: 10001,
          number: 42,
          state: "open",
          title: "feat(auth): add OAuth2 provider support",
          body: "Updated commit with fixes.",
          head: {
            sha: "newsha22222222",
            ref: "feat/oauth2",
          },
          base: {
            ref: "main",
          },
        },
        repository: {
          id: mockGithubRepoId,
          full_name: "acme-corp/project-brain",
        },
        installation: {
          id: 555666,
        },
      };

      const result = await handlePullRequestEvent(payload);

      expect(result.status).toBe("processed");
      expect(result.repoId).toBe(mockRepoId);
      expect(result.orgId).toBe(mockOrgId);
      expect(result.prNumber).toBe(42);
      expect(result.headSha).toBe("newsha22222222");
      expect(result.action).toBe("synchronize");

      expect(enqueueSpy).toHaveBeenCalled();
    });

    it("ignores non-review actions ('closed', 'reopened', 'labeled', 'edited') safely", async () => {
      const unsupportedActions = [
        "closed",
        "reopened",
        "labeled",
        "unlabeled",
        "edited",
        "assigned",
      ];

      for (const action of unsupportedActions) {
        const payload: GitHubPullRequestPayload = {
          action: action as any,
          number: 10,
          pull_request: {
            id: 10002,
            number: 10,
            state: "open",
            head: { sha: "sha999" },
          },
          repository: {
            id: mockGithubRepoId,
            full_name: "acme-corp/project-brain",
          },
        };

        const result = await handlePullRequestEvent(payload);
        expect(result.status).toBe("ignored");
        expect(result.reason).toContain(`Action "${action}" is not handled`);
      }

      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("gracefully aborts when repository is not connected to DevOrbit (not in DB)", async () => {
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      })) as any);

      const payload: GitHubPullRequestPayload = {
        action: "opened",
        number: 7,
        pull_request: {
          id: 10003,
          number: 7,
          state: "open",
          head: { sha: "sha777" },
        },
        repository: {
          id: 999999999,
          full_name: "external/unknown-repo",
        },
      };

      const result = await handlePullRequestEvent(payload);
      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("not connected to DevOrbit");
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

      const payload: GitHubPullRequestPayload = {
        action: "opened",
        number: 7,
        pull_request: {
          id: 10003,
          number: 7,
          state: "open",
          head: { sha: "sha777" },
        },
        repository: {
          id: mockGithubRepoId,
          full_name: "acme-corp/project-brain",
        },
      };

      const result = await handlePullRequestEvent(payload);
      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("is inactive");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("gracefully aborts when AI PR review is disabled for the repository", async () => {
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ ...mockActiveRepo, aiPrReviewEnabled: false }]),
          }),
        }),
      })) as any);

      const payload: GitHubPullRequestPayload = {
        action: "opened",
        number: 7,
        pull_request: {
          id: 10003,
          number: 7,
          state: "open",
          head: { sha: "sha777" },
        },
        repository: {
          id: mockGithubRepoId,
          full_name: "acme-corp/project-brain",
        },
      };

      const result = await handlePullRequestEvent(payload);
      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("AI PR review is disabled");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("Fail-Closed Security: gracefully handles database errors without throwing", async () => {
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.reject(new Error("Database connection timeout")),
          }),
        }),
      })) as any);

      const payload: GitHubPullRequestPayload = {
        action: "opened",
        number: 7,
        pull_request: {
          id: 10003,
          number: 7,
          state: "open",
          head: { sha: "sha777" },
        },
        repository: {
          id: mockGithubRepoId,
          full_name: "acme-corp/project-brain",
        },
      };

      const result = await handlePullRequestEvent(payload);
      expect(result.status).toBe("error");
      expect(result.reason).toContain("Database error");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });

    it("gracefully handles invalid payloads missing repository or pull_request information", async () => {
      const invalidPayload1: any = null;
      const invalidPayload2: any = { action: "opened" };
      const invalidPayload3: any = { action: "opened", pull_request: { number: 1 } };

      expect((await handlePullRequestEvent(invalidPayload1)).status).toBe("ignored");
      expect((await handlePullRequestEvent(invalidPayload2)).status).toBe("ignored");
      expect((await handlePullRequestEvent(invalidPayload3)).status).toBe("ignored");
      expect(enqueueSpy).not.toHaveBeenCalled();
    });
  });

  describe("Integration with processWebhookAsync Router", () => {
    it("dispatches pull_request events to handlePullRequestEvent", async () => {
      const prSpy = spyOn(pullRequestModule, "handlePullRequestEvent").mockResolvedValue({
        status: "processed",
        repoId: mockRepoId,
        orgId: mockOrgId,
        prNumber: 42,
        headSha: "sha42",
      });

      const payload = {
        action: "opened",
        number: 42,
        pull_request: { number: 42, head: { sha: "sha42" } },
        repository: { id: mockGithubRepoId },
      };

      await processWebhookAsync("pull_request", payload, "deliv-pr-123");
      expect(prSpy).toHaveBeenCalledWith(payload as any);
      prSpy.mockRestore();
    });
  });

  describe("Temporal Dispatch (startPRReviewWorkflow & enqueuePRReviewJob)", () => {
    it("enqueuePRReviewJob dispatches startPRReviewWorkflow with expected parameters", async () => {
      enqueueSpy.mockRestore(); // Use real enqueuePRReviewJob

      await enqueuePRReviewJob({
        repoId: mockRepoId,
        orgId: mockOrgId,
        prNumber: 42,
        headSha: "sha123456",
        repoFullName: "acme-corp/project-brain",
        prTitle: "feat: add feature",
        prBody: "description",
        installationId: 999,
      });

      expect(startWorkflowSpy).toHaveBeenCalledWith({
        repoId: mockRepoId,
        orgId: mockOrgId,
        prNumber: 42,
        headSha: "sha123456",
        repoFullName: "acme-corp/project-brain",
        prTitle: "feat: add feature",
        prBody: "description",
        baseRef: "main",
        headRef: "unknown",
        installationId: 999,
      });
    });

    it("formats deterministic workflow ID 'pr-review-${repoId}-${prNumber}'", async () => {
      startWorkflowSpy.mockRestore(); // Test real startPRReviewWorkflow formatting in test mode

      const handle = await temporalModule.startPRReviewWorkflow({
        repoId: mockRepoId,
        orgId: mockOrgId,
        prNumber: 10,
        headSha: "sha_new_commit",
        repoFullName: "acme-corp/project-brain",
      });

      expect(handle.workflowId).toBe(`pr-review-${mockRepoId}-10`);
    });
  });
});
