import { describe, expect, it, beforeEach, spyOn } from "bun:test";
import { db } from "../src/db";
import {
  handlePullRequestEvent,
  calculateLeadTimeMinutes,
  recordMergedPRLeadTime,
  type GitHubPullRequestPayload,
} from "../src/lib/webhooks/pull_request";
import {
  handleDeploymentStatusEvent,
  type GitHubDeploymentStatusPayload,
} from "../src/lib/webhooks/deployment_status";
import * as pullRequestModule from "../src/lib/webhooks/pull_request";
import * as deploymentStatusModule from "../src/lib/webhooks/deployment_status";
import * as temporalModule from "../src/lib/temporal";
import { processWebhookAsync } from "../src/lib/webhook-router";

describe("Task 133: DORA Webhook Capture Suite", () => {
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
  let insertedRows: unknown[];

  const mergedPRPayload = (): GitHubPullRequestPayload => ({
    action: "closed",
    number: 42,
    pull_request: {
      id: 1,
      number: 42,
      state: "closed",
      head: { sha: "abc123def4567890abcdef1234567890abcd12ef", ref: "feature/x" },
      created_at: "2026-08-20T10:00:00Z",
      merged_at: "2026-08-20T11:30:00Z",
      closed_at: "2026-08-20T11:30:00Z",
      merged: true,
    },
    repository: { id: 987654321, full_name: "acme-corp/project-brain" },
  });

  const productionSuccessPayload = (): GitHubDeploymentStatusPayload => ({
    action: "created",
    deployment: {
      id: 777,
      sha: "abc123def4567890abcdef1234567890abcd12ef",
      environment: "production",
    },
    deployment_status: {
      id: 888,
      state: "success",
      environment: "production",
      created_at: "2026-08-20T12:00:00Z",
    },
    repository: { id: 987654321, full_name: "acme-corp/project-brain" },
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
        return { onConflictDoNothing: () => Promise.resolve([]) };
      },
    })) as any);

    // PR review pipeline deps (unused by DORA capture but invoked by the router)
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

  describe("calculateLeadTimeMinutes", () => {
    it("returns exactly 90 for a 10:00Z -> 11:30Z merge", () => {
      expect(calculateLeadTimeMinutes("2026-08-20T10:00:00Z", "2026-08-20T11:30:00Z")).toBe(90);
    });

    it("clamps negative durations to zero (clock skew)", () => {
      expect(calculateLeadTimeMinutes("2026-08-20T11:30:00Z", "2026-08-20T10:00:00Z")).toBe(0);
    });

    it("floors partial minutes", () => {
      expect(calculateLeadTimeMinutes("2026-08-20T10:00:00Z", "2026-08-20T10:01:59Z")).toBe(1);
    });
  });

  describe("recordMergedPRLeadTime", () => {
    it("inserts a lead_times row for a closed+merged pull request", async () => {
      const result = await recordMergedPRLeadTime(mergedPRPayload());

      expect(result.status).toBe("processed");
      expect(result.repoId).toBe(mockRepoId);
      expect(result.leadTimeMinutes).toBe(90);
      expect(insertedRows).toHaveLength(1);
      expect(insertedRows[0]).toEqual({
        repoId: mockRepoId,
        prNumber: 42,
        createdAt: new Date("2026-08-20T10:00:00Z"),
        mergedAt: new Date("2026-08-20T11:30:00Z"),
        leadTimeMinutes: 90,
      });
    });

    it("ignores closed-but-unmerged pull requests entirely", async () => {
      const payload = mergedPRPayload();
      payload.pull_request!.merged = false;
      payload.pull_request!.merged_at = null;

      const result = await recordMergedPRLeadTime(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });

    it("ignores non-closed actions without touching the database write path", async () => {
      const payload = mergedPRPayload();
      payload.action = "opened";
      payload.pull_request!.merged = undefined;

      const result = await recordMergedPRLeadTime(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });

    it("ignores merged payloads that are missing timestamps", async () => {
      const payload = mergedPRPayload();
      payload.pull_request!.created_at = undefined;

      const result = await recordMergedPRLeadTime(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });

    it("ignores events for repositories that are not connected", async () => {
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      })) as any);

      const result = await recordMergedPRLeadTime(mergedPRPayload());

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });
  });

  describe("handleDeploymentStatusEvent", () => {
    it("inserts a deployments row for a successful production deployment", async () => {
      const result = await handleDeploymentStatusEvent(productionSuccessPayload());

      expect(result.status).toBe("processed");
      expect(result.environment).toBe("production");
      expect(insertedRows).toHaveLength(1);
      expect(insertedRows[0]).toEqual({
        repoId: mockRepoId,
        environment: "production",
        deployedAt: new Date("2026-08-20T12:00:00Z"),
        commitSha: "abc123def4567890abcdef1234567890abcd12ef",
      });
    });

    it("ignores failed or pending deployment statuses", async () => {
      const payload = productionSuccessPayload();
      payload.deployment_status!.state = "failure";

      const result = await handleDeploymentStatusEvent(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });

    it("ignores successful deployments to non-production environments", async () => {
      const payload = productionSuccessPayload();
      payload.deployment_status!.environment = "staging";

      const result = await handleDeploymentStatusEvent(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });
  });

  describe("webhook router integration", () => {
    it("routes deployment_status events to the DORA handler", async () => {
      const handlerSpy = spyOn(deploymentStatusModule, "handleDeploymentStatusEvent");

      await processWebhookAsync("deployment_status", productionSuccessPayload(), "delivery-dora-1");

      expect(handlerSpy).toHaveBeenCalledTimes(1);
      handlerSpy.mockRestore();
    });

    it("captures lead time when a merged pull_request event flows through", async () => {
      const reviewSpy = spyOn(pullRequestModule, "handlePullRequestEvent");
      const leadTimeSpy = spyOn(pullRequestModule, "recordMergedPRLeadTime");

      await processWebhookAsync(
        "pull_request",
        mergedPRPayload() as unknown as Record<string, unknown>,
        "delivery-dora-2"
      );

      expect(reviewSpy).toHaveBeenCalledTimes(1);
      expect(leadTimeSpy).toHaveBeenCalledTimes(1);
      reviewSpy.mockRestore();
      leadTimeSpy.mockRestore();
    });

    it("still runs the existing review flow end-to-end for opened PRs", async () => {
      const payload = mergedPRPayload();
      payload.action = "opened";
      payload.pull_request!.state = "open";

      const result = await handlePullRequestEvent(payload);

      expect(result.status).toBe("processed");
      expect(insertedRows).toHaveLength(0);
    });
  });
});
