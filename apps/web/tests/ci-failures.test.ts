import { describe, expect, it, beforeEach, spyOn } from "bun:test";
import { db } from "../src/db";
import {
  handleCheckRunEvent,
  handleWorkflowRunEvent,
  type GitHubCheckRunPayload,
  type GitHubWorkflowRunPayload,
} from "../src/lib/webhooks/ci_failures";
import * as ciFailuresModule from "../src/lib/webhooks/ci_failures";
import { processWebhookAsync } from "../src/lib/webhook-router";

describe("Task 185: CI failure webhook ingestion suite", () => {
  const mockRepoId = "c2222222-2222-2222-2222-222222222222";
  const mockOrgId = "b2222222-2222-2222-2222-222222222222";
  const mockGithubRepoId = "1122334455";

  const mockActiveRepo = {
    id: mockRepoId,
    orgId: mockOrgId,
    githubRepoId: mockGithubRepoId,
    fullName: "acme-corp/ci-demo",
    defaultBranch: "main",
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  let insertedRows: unknown[];
  let conflictTargets: unknown[];

  const failedWorkflowRunPayload = (): GitHubWorkflowRunPayload => ({
    action: "completed",
    workflow_run: {
      id: 987654321,
      name: "CI",
      head_sha: "abc123def4567890abcdef1234567890abcd12ef",
      head_branch: "feature/login",
      conclusion: "failure",
      html_url: "https://github.com/acme-corp/ci-demo/actions/runs/987654321",
    },
    repository: { id: 1122334455, full_name: "acme-corp/ci-demo" },
  });

  const failedCheckRunPayload = (): GitHubCheckRunPayload => ({
    action: "completed",
    check_run: {
      id: 555666777,
      name: "build (ubuntu-latest)",
      head_sha: "def456abc1237890abcdef1234567890abcd12ef",
      conclusion: "failure",
      html_url: "https://github.com/acme-corp/ci-demo/runs/555666777",
      check_suite: { head_branch: "feature/login" },
    },
    repository: { id: 1122334455, full_name: "acme-corp/ci-demo" },
  });

  beforeEach(() => {
    insertedRows = [];
    conflictTargets = [];

    spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([mockActiveRepo]),
        }),
      }),
    })) as any);

    spyOn(db, "insert").mockImplementation(((table: unknown) => ({
      values: (row: unknown) => {
        insertedRows.push({ table, row });
        return {
          onConflictDoNothing: (target?: unknown) => {
            conflictTargets.push(target ?? "no-target");
            return Promise.resolve([]);
          },
        };
      },
    })) as any);
  });

  describe("handleWorkflowRunEvent", () => {
    it("persists a ci_failures row for a completed failure conclusion", async () => {
      const result = await handleWorkflowRunEvent(failedWorkflowRunPayload());

      expect(result.status).toBe("processed");
      expect(result.repoId).toBe(mockRepoId);
      expect(insertedRows).toHaveLength(1);
      const row = (insertedRows[0] as { row: Record<string, unknown> }).row;
      expect(row).toEqual(
        expect.objectContaining({
          repoId: mockRepoId,
          externalRunId: "workflow_run:987654321",
          commitSha: "abc123def4567890abcdef1234567890abcd12ef",
          branchName: "feature/login",
          status: "unresolved",
        })
      );
    });

    it("ignores a completed success conclusion without touching the database", async () => {
      const payload = failedWorkflowRunPayload();
      payload.workflow_run!.conclusion = "success";

      const result = await handleWorkflowRunEvent(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });

    it("ignores non-completed actions", async () => {
      const payload = failedWorkflowRunPayload();
      payload.action = "requested";

      const result = await handleWorkflowRunEvent(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });

    it("dedups on external run id via onConflictDoNothing", async () => {
      await handleWorkflowRunEvent(failedWorkflowRunPayload());

      expect(conflictTargets).toHaveLength(1);
      expect(conflictTargets[0]).toEqual(expect.objectContaining({ target: expect.anything() }));
    });

    it("ignores events for repositories that are not connected", async () => {
      spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      })) as any);

      const result = await handleWorkflowRunEvent(failedWorkflowRunPayload());

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });
  });

  describe("handleCheckRunEvent", () => {
    it("persists a ci_failures row for a completed failure conclusion", async () => {
      const result = await handleCheckRunEvent(failedCheckRunPayload());

      expect(result.status).toBe("processed");
      expect(result.repoId).toBe(mockRepoId);
      expect(insertedRows).toHaveLength(1);
      const row = (insertedRows[0] as { row: Record<string, unknown> }).row;
      expect(row).toEqual(
        expect.objectContaining({
          repoId: mockRepoId,
          externalRunId: "check_run:555666777",
          commitSha: "def456abc1237890abcdef1234567890abcd12ef",
          branchName: "feature/login",
          status: "unresolved",
        })
      );
    });

    it("ignores a completed success conclusion without touching the database", async () => {
      const payload = failedCheckRunPayload();
      payload.check_run!.conclusion = "success";

      const result = await handleCheckRunEvent(payload);

      expect(result.status).toBe("ignored");
      expect(insertedRows).toHaveLength(0);
    });
  });

  describe("webhook router integration", () => {
    it("routes check_run events to the CI failure handler", async () => {
      const handlerSpy = spyOn(ciFailuresModule, "handleCheckRunEvent");

      await processWebhookAsync(
        "check_run",
        failedCheckRunPayload() as unknown as Record<string, unknown>,
        "delivery-ci-1"
      );

      expect(handlerSpy).toHaveBeenCalledTimes(1);
      handlerSpy.mockRestore();
    });

    it("routes workflow_run events to the CI failure handler", async () => {
      const handlerSpy = spyOn(ciFailuresModule, "handleWorkflowRunEvent");

      await processWebhookAsync(
        "workflow_run",
        failedWorkflowRunPayload() as unknown as Record<string, unknown>,
        "delivery-ci-2"
      );

      expect(handlerSpy).toHaveBeenCalledTimes(1);
      handlerSpy.mockRestore();
    });
  });
});
