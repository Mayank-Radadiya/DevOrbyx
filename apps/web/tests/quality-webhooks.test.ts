import { describe, expect, it, beforeEach, spyOn } from "bun:test";
import { db } from "../src/db";
import {
  recordMergedPRSizeMetrics,
  isBotAuthor,
  type GitHubPullRequestPayload,
} from "../src/lib/webhooks/pull_request";
import {
  handlePullRequestReviewEvent,
  type GitHubPullRequestReviewPayload,
} from "../src/lib/webhooks/pull_request_review";
import * as pullRequestModule from "../src/lib/webhooks/pull_request";
import * as pullRequestReviewModule from "../src/lib/webhooks/pull_request_review";
import * as temporalModule from "../src/lib/temporal";
import { processWebhookAsync } from "../src/lib/webhook-router";

describe("Task 135: Code Quality Webhook Capture Suite", () => {
  const mockRepoId = "d1111111-1111-1111-1111-111111111111";
  const mockOrgId = "e1111111-1111-1111-1111-111111111111";
  const mockGithubRepoId = "555444333";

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
  let insertedRows: unknown[];

  const mergedPRPayload = (): GitHubPullRequestPayload => ({
    action: "closed",
    number: 42,
    pull_request: {
      id: 1,
      number: 42,
      state: "closed",
      title: "feat: add widget",
      user: { login: "octocat" },
      head: { sha: "abc123def4567890abcdef1234567890abcd12ef", ref: "feature/x" },
      created_at: "2026-08-20T10:00:00Z",
      merged_at: "2026-08-20T11:30:00Z",
      closed_at: "2026-08-20T11:30:00Z",
      merged: true,
      additions: 150,
      deletions: 50,
    },
    repository: { id: 555444333, full_name: "acme-corp/project-brain" },
  });

  const reviewSubmittedPayload = (): GitHubPullRequestReviewPayload => ({
    action: "submitted",
    review: {
      id: 9001,
      user: { login: "hubot" },
      state: "approved",
      submitted_at: "2026-08-20T11:30:00Z",
    },
    pull_request: {
      id: 1,
      number: 42,
      state: "open",
      user: { login: "octocat" },
      head: { sha: "abc123def4567890abcdef1234567890abcd12ef", ref: "feature/x" },
      created_at: "2026-08-20T10:00:00Z",
    },
    repository: { id: 555444333, full_name: "acme-corp/project-brain" },
  });

  beforeEach(() => {
    insertedRows = [];

    selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([mockActiveRepo]),
        }),
      }),
    })) as any);

    spyOn(db, "insert").mockImplementation((() => ({
      values: (row: unknown) => {
        insertedRows.push(row);
        return {
          onConflictDoNothing: () => Promise.resolve([]),
          onConflictDoUpdate: () => Promise.resolve([]),
        };
      },
    })) as any);

    // PR review pipeline deps (unused by quality capture but invoked by the router)
    spyOn(pullRequestModule, "enqueuePRReviewJob").mockResolvedValue();
    spyOn(temporalModule, "startPRReviewWorkflow").mockResolvedValue({
      workflowId: `pr-review-${mockRepoId}-42`,
      result: async () => ({ status: "completed" }),
    } as any);

    spyOn(db, "transaction").mockImplementation(async (cb: any) =>
      cb({
        select: () => ({
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ id: mockOrgId, plan: "pro" }]),
              for: () => Promise.resolve([]),
            }),
          }),
        }),
        insert: () => ({
          values: () => ({
            onConflictDoNothing: () => ({ returning: () => Promise.resolve([]) }),
            returning: () => Promise.resolve([{ id: "usage_1" }]),
          }),
        }),
        update: () => ({
          set: () => ({
            where: () => ({ returning: () => Promise.resolve([]) }),
          }),
        }),
      })
    );
  });

  describe("isBotAuthor", () => {
    it("flags [bot]-suffixed logins", () => {
      expect(isBotAuthor("dependabot[bot]")).toBe(true);
      expect(isBotAuthor("github-actions[bot]")).toBe(true);
      expect(isBotAuthor("renovate[bot]")).toBe(true);
    });

    it("does not flag human logins or missing authors", () => {
      expect(isBotAuthor("octocat")).toBe(false);
      expect(isBotAuthor(undefined)).toBe(false);
      expect(isBotAuthor(null)).toBe(false);
    });
  });

  describe("recordMergedPRSizeMetrics", () => {
    it("upserts a code_metrics row with size data for a merged PR", async () => {
      const result = await recordMergedPRSizeMetrics(mergedPRPayload());

      expect(result.status).toBe("processed");
      expect(result.repoId).toBe(mockRepoId);
      expect(result.isRevert).toBe(false);
      expect(result.isBot).toBe(false);
      expect(insertedRows).toHaveLength(1);
      expect(insertedRows[0]).toEqual({
        repoId: mockRepoId,
        prNumber: 42,
        linesAdded: 150,
        linesDeleted: 50,
        isRevert: false,
        isBot: false,
      });
    });

    it("detects reverts via the git default Revert-quote title prefix", async () => {
      const payload = mergedPRPayload();
      payload.pull_request!.title = 'Revert "feat: add widget"';

      const result = await recordMergedPRSizeMetrics(payload);

      expect(result.status).toBe("processed");
      expect(result.isRevert).toBe(true);
      expect((insertedRows[0] as any).isRevert).toBe(true);
    });

    it("flags bot-authored PRs like Dependabot lockfile bumps", async () => {
      const payload = mergedPRPayload();
      payload.pull_request!.user = { login: "dependabot[bot]" };
      payload.pull_request!.additions = 85000;

      const result = await recordMergedPRSizeMetrics(payload);

      expect(result.status).toBe("processed");
      expect(result.isBot).toBe(true);
      expect((insertedRows[0] as any).isBot).toBe(true);
      expect((insertedRows[0] as any).linesAdded).toBe(85000);
    });

    it("ignores closed-but-unmerged pull requests entirely", async () => {
      const payload = mergedPRPayload();
      payload.pull_request!.merged = false;
      payload.pull_request!.merged_at = null;

      const result = await recordMergedPRSizeMetrics(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });

    it("ignores non-closed actions without touching the database write path", async () => {
      const payload = mergedPRPayload();
      payload.action = "opened";

      const result = await recordMergedPRSizeMetrics(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });

    it("defaults missing additions/deletions to zero instead of failing", async () => {
      const payload = mergedPRPayload() as any;
      delete payload.pull_request.additions;
      delete payload.pull_request.deletions;

      const result = await recordMergedPRSizeMetrics(payload);

      expect(result.status).toBe("processed");
      expect((insertedRows[0] as any).linesAdded).toBe(0);
      expect((insertedRows[0] as any).linesDeleted).toBe(0);
    });

    it("ignores events for repositories that are not connected", async () => {
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      })) as any);

      const result = await recordMergedPRSizeMetrics(mergedPRPayload());

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });
  });

  describe("handlePullRequestReviewEvent", () => {
    it("records review turnaround as first-review minus PR-open time", async () => {
      const result = await handlePullRequestReviewEvent(reviewSubmittedPayload());

      expect(result.status).toBe("processed");
      expect(result.repoId).toBe(mockRepoId);
      expect(result.reviewDurationMinutes).toBe(90);
      expect(insertedRows).toHaveLength(1);
      expect(insertedRows[0]).toEqual({
        repoId: mockRepoId,
        prNumber: 42,
        reviewDurationMinutes: 90,
        isBot: false,
      });
    });

    it("clamps negative turnaround to zero (clock skew)", async () => {
      const payload = reviewSubmittedPayload();
      payload.review!.submitted_at = "2026-08-20T09:00:00Z";

      const result = await handlePullRequestReviewEvent(payload);

      expect(result.status).toBe("processed");
      expect(result.reviewDurationMinutes).toBe(0);
    });

    it("floors partial minutes", async () => {
      const payload = reviewSubmittedPayload();
      payload.review!.submitted_at = "2026-08-20T10:01:59Z";

      const result = await handlePullRequestReviewEvent(payload);

      expect(result.reviewDurationMinutes).toBe(1);
    });

    it("ignores author self-reviews", async () => {
      const payload = reviewSubmittedPayload();
      payload.review!.user = { login: "octocat" };

      const result = await handlePullRequestReviewEvent(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });

    it("ignores edited/dismissed review actions", async () => {
      const payload = reviewSubmittedPayload();
      payload.action = "edited";

      const result = await handlePullRequestReviewEvent(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });

    it("ignores payloads missing timestamps", async () => {
      const payload = reviewSubmittedPayload();
      payload.review!.submitted_at = null;

      const result = await handlePullRequestReviewEvent(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });
  });

  describe("webhook router integration", () => {
    it("routes pull_request_review events to the quality handler", async () => {
      const reviewSpy = spyOn(pullRequestReviewModule, "handlePullRequestReviewEvent");

      await processWebhookAsync(
        "pull_request_review",
        reviewSubmittedPayload() as unknown as Record<string, unknown>,
        "delivery-quality-1"
      );

      expect(reviewSpy).toHaveBeenCalledTimes(1);
      reviewSpy.mockRestore();
    });

    it("captures size metrics when a merged pull_request event flows through", async () => {
      const sizeSpy = spyOn(pullRequestModule, "recordMergedPRSizeMetrics");

      await processWebhookAsync(
        "pull_request",
        mergedPRPayload() as unknown as Record<string, unknown>,
        "delivery-quality-2"
      );

      expect(sizeSpy).toHaveBeenCalledTimes(1);
      sizeSpy.mockRestore();
    });
  });
});
