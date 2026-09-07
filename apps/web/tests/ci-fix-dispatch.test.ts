import { describe, expect, it, beforeEach, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { truncateCiLogs } from "../src/lib/ci/log-truncation";
import { dispatchCiFix, extractCiFailureLogs } from "../src/lib/ci/ci-fix-service";
import { POST as fixRouteHandler } from "../src/app/api/ci-failures/[id]/fix/route";
import { db, ciFailures, issues, orgs, repos, runs } from "../src/db";
import * as authUtils from "../src/lib/auth-utils";
import * as rbacModule from "../src/lib/rbac";
import * as temporalModule from "../src/lib/temporal";
import * as auditModule from "../src/lib/audit-logger";

describe("Task 186: One-click CI fix dispatch suite", () => {
  const mockUserId = "u1111111-1111-1111-1111-111111111111";
  const mockOrgId = "o1111111-1111-1111-1111-111111111111";
  const mockRepoId = "r1111111-1111-1111-1111-111111111111";
  const mockFailureId = "f1111111-1111-1111-1111-111111111111";
  const mockSyntheticIssueId = "i1111111-1111-1111-1111-111111111111";
  const mockRunId = "run11111-1111-1111-1111-111111111111";

  const mockCiFailure = {
    id: mockFailureId,
    repoId: mockRepoId,
    externalRunId: "workflow_run:987654321",
    eventType: "workflow_run",
    jobName: "build-and-test",
    commitSha: "abc123def4567890abcdef1234567890abcd12ef",
    branchName: "feature/auth-fix",
    logUrl: "https://github.com/acme/demo/actions/runs/987654321",
    status: "unresolved" as const,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockRepo = {
    id: mockRepoId,
    orgId: mockOrgId,
    fullName: "acme/demo",
    defaultBranch: "main",
    isActive: true,
  };

  const mockOrg = {
    id: mockOrgId,
    githubInstallationId: 12345,
  };

  // Helper to generate a 10,000-line CI log with specific error regions
  function generate10kLineLog(): string {
    const lines: string[] = [];
    // Lines 1 - 7500: build output
    for (let i = 1; i <= 7500; i++) {
      lines.push(`[INFO] Step ${i}: Downloading and verifying dependency pkg-${i}... OK`);
    }
    // Lines 7501 - 7510: Targeted failure / error stack trace
    lines.push("=== RUN   TestAuthMiddleware");
    lines.push("=== RUN   TestAuthMiddleware/token_expired");
    lines.push("    auth_test.go:128: Error: Test failed: Expected status 200 but received 500");
    lines.push("    auth_test.go:129: Traceback (most recent call last):");
    lines.push("      at VerifyToken (token.go:45)");
    lines.push("      at HandleRequest (handler.go:88)");
    lines.push("--- FAIL: TestAuthMiddleware (0.42s)");
    lines.push("    --- FAIL: TestAuthMiddleware/token_expired (0.05s)");
    lines.push("fatal: database connection timeout during test");
    lines.push("FAIL");
    // Lines 7511 - 9980: cleanup steps
    for (let i = 7511; i <= 9980; i++) {
      lines.push(`[DEBUG] Cleaned up temporary artifact tmp-${i}.dat`);
    }
    // Lines 9981 - 10000: final exit summary
    for (let i = 9981; i <= 9998; i++) {
      lines.push(`[SUMMARY] Teardown step ${i}`);
    }
    lines.push("FAILED: 1 test failed out of 42 suites.");
    lines.push("Process exited with code 1");
    return lines.join("\n");
  }

  describe("Log Truncation Utility (truncateCiLogs)", () => {
    it("returns raw logs untouched if line count is already under maxLines", () => {
      const shortLog = "line 1\nline 2\nError: failed\nline 4";
      const result = truncateCiLogs(shortLog, { maxLines: 500 });
      expect(result).toBe(shortLog);
    });

    it("slices a mock 10,000-line CI log down to targeted error boundaries and tail within 500 lines", () => {
      const hugeLog = generate10kLineLog();
      expect(hugeLog.split("\n").length).toBe(10000);

      const truncated = truncateCiLogs(hugeLog, { maxLines: 500 });
      const resultLines = truncated.split("\n");

      // Assert total output lines is capped <= 500 (plus small omission markers)
      expect(resultLines.length).toBeLessThanOrEqual(505);

      // Assert it preserves the targeted error boundary
      expect(truncated).toContain("Error: Test failed: Expected status 200 but received 500");
      expect(truncated).toContain("Traceback (most recent call last):");
      expect(truncated).toContain("VerifyToken (token.go:45)");
      expect(truncated).toContain("--- FAIL: TestAuthMiddleware (0.42s)");
      expect(truncated).toContain("fatal: database connection timeout during test");

      // Assert it preserves the tail summary
      expect(truncated).toContain("FAILED: 1 test failed out of 42 suites.");
      expect(truncated).toContain("Process exited with code 1");

      // Assert it omitted early non-error noise (e.g. line 1000)
      expect(truncated).not.toContain("Step 1000: Downloading");
      expect(truncated).toContain("... [ DevOrbit: omitted lines");
    });

    it("falls back to the last 500 lines when no explicit error keywords match in a massive log", () => {
      const lines = Array.from({ length: 2000 }, (_, i) => `Plain output line ${i + 1}`);
      const rawLog = lines.join("\n");

      const truncated = truncateCiLogs(rawLog, { maxLines: 500 });
      const resultLines = truncated.split("\n");

      expect(resultLines.length).toBeLessThanOrEqual(502);
      expect(truncated).toContain("showing last 500 lines");
      expect(truncated).toContain("Plain output line 2000");
      expect(truncated).not.toContain("Plain output line 1\n");
    });
  });

  describe("CI Log Extraction & Expired Logs Handling", () => {
    it("gracefully catches 404 (expired logs) and halts without throwing", async () => {
      const mockOctokit = {
        rest: {
          actions: {
            listJobsForWorkflowRun: async () => {
              const error: any = new Error("Not Found");
              error.status = 404;
              throw error;
            },
            downloadWorkflowRunLogs: async () => {
              const error: any = new Error("Not Found");
              error.status = 404;
              throw error;
            },
          },
        },
      } as any;

      const result = await extractCiFailureLogs({
        octokit: mockOctokit,
        owner: "acme",
        repo: "demo",
        eventType: "workflow_run",
        externalRunId: "workflow_run:987654321",
      });

      expect(result.success).toBe(false);
      expect(result.statusCode).toBe(404);
      expect(result.error).toContain("expired or are inaccessible (HTTP 404)");
      expect(result.logs).toBe("");
    });

    it("gracefully catches 410 (gone / archived logs) and halts without throwing", async () => {
      const mockOctokit = {
        rest: {
          actions: {
            listJobsForWorkflowRun: async () => ({
              data: { jobs: [{ id: 777, name: "test", conclusion: "failure" }] },
            }),
            downloadJobLogsForWorkflowRun: async () => {
              const error: any = new Error("Gone");
              error.status = 410;
              throw error;
            },
            downloadWorkflowRunLogs: async () => {
              const error: any = new Error("Gone");
              error.status = 410;
              throw error;
            },
          },
        },
      } as any;

      const result = await extractCiFailureLogs({
        octokit: mockOctokit,
        owner: "acme",
        repo: "demo",
        eventType: "workflow_run",
        externalRunId: "workflow_run:987654321",
      });

      expect(result.success).toBe(false);
      expect(result.statusCode).toBe(410);
      expect(result.error).toContain("expired or are inaccessible (HTTP 410)");
    });
  });

  describe("Synthetic Issue Creation & Run Workflow Dispatch", () => {
    let insertedRows: Array<{ table: any; row: any }> = [];
    let updatedRows: Array<{ table: any; values: any; where: any }> = [];
    let startWorkflowSpy: any;

    beforeEach(() => {
      insertedRows = [];
      updatedRows = [];

      spyOn(auditModule, "logAuditAction").mockResolvedValue(undefined as any);

      startWorkflowSpy = spyOn(temporalModule, "startRunWorkflow").mockResolvedValue({
        workflowId: `run-issue-${mockSyntheticIssueId}`,
        result: async () => ({ status: "queued", run_id: mockRunId }),
      } as any);

      spyOn(db, "select").mockImplementation(((_fields: any) => ({
        from: (table: any) => ({
          where: () => ({
            limit: () => {
              if (table === ciFailures) return Promise.resolve([mockCiFailure]);
              if (table === repos) return Promise.resolve([mockRepo]);
              if (table === orgs) return Promise.resolve([mockOrg]);
              return Promise.resolve([]);
            },
            then: (resolve: any) => {
              // min github_issue_number query
              return resolve([{ minNum: -3 }]);
            },
          }),
        }),
      })) as any);

      spyOn(db, "insert").mockImplementation(((table: any) => ({
        values: (row: any) => {
          insertedRows.push({ table, row });
          return {
            returning: (_returningFields: any) => {
              if (table === issues) {
                return Promise.resolve([{ id: mockSyntheticIssueId }]);
              }
              if (table === runs) {
                return Promise.resolve([{ id: mockRunId }]);
              }
              return Promise.resolve([{ id: "generated-id" }]);
            },
          };
        },
      })) as any);

      spyOn(db, "update").mockImplementation(((table: any) => ({
        set: (values: any) => ({
          where: (whereClause: any) => {
            updatedRows.push({ table, values, where: whereClause });
            return Promise.resolve([]);
          },
        }),
      })) as any);
    });

    it("slices 10,000-line log, creates synthetic issue record, and dispatches Temporal workflow start", async () => {
      const mock10kLog = generate10kLineLog();

      const result = await dispatchCiFix({
        ciFailureId: mockFailureId,
        userId: mockUserId,
        mockRawLogs: mock10kLog,
      });

      expect(result.success).toBe(true);
      expect(result.runId).toBe(mockRunId);
      expect(result.issueId).toBe(mockSyntheticIssueId);
      expect(result.workflowId).toBe(`run-issue-${mockSyntheticIssueId}`);

      // Verify synthetic issue was created in the database
      const issueInsert = insertedRows.find((r) => r.table === issues);
      expect(issueInsert).toBeDefined();
      const issueRow = issueInsert!.row;
      expect(issueRow.repoId).toBe(mockRepoId);
      expect(issueRow.githubIssueNumber).toBe(-4); // -3 - 1 = -4 (negative synthetic sequence)
      expect(issueRow.githubIssueId).toBe(`synthetic:ci_failure:${mockFailureId}`);
      expect(issueRow.title).toContain("Fix CI failure: build-and-test");
      expect(issueRow.body).toContain("Error: Test failed: Expected status 200 but received 500");
      expect(issueRow.body).toContain("Process exited with code 1");
      expect(issueRow.authorGithubUsername).toBe("devorbit-bot");
      expect(issueRow.labels).toEqual(["ci-failure", "synthetic"]);

      // Verify ci_failures status was updated to "fixing"
      const ciUpdate = updatedRows.find((u) => u.table === ciFailures);
      expect(ciUpdate).toBeDefined();
      expect(ciUpdate!.values.status).toBe("fixing");

      // Verify runs row was created targeting the synthetic issue
      const runInsert = insertedRows.find((r) => r.table === runs);
      expect(runInsert).toBeDefined();
      expect(runInsert!.row.repoId).toBe(mockRepoId);
      expect(runInsert!.row.issueId).toBe(mockSyntheticIssueId);
      expect(runInsert!.row.status).toBe("queued");
      expect(runInsert!.row.triggeredByUserId).toBe(mockUserId);

      // Verify Temporal startRunWorkflow was called with correct parameters
      expect(startWorkflowSpy).toHaveBeenCalledTimes(1);
      const startArgs = startWorkflowSpy.mock.calls[0][0];
      expect(startArgs).toEqual(
        expect.objectContaining({
          runId: mockRunId,
          repoId: mockRepoId,
          orgId: mockOrgId,
          issueId: mockSyntheticIssueId,
          ciFailureId: mockFailureId,
          isSynthetic: true,
          triggeredByUserId: mockUserId,
        })
      );
      expect(startArgs.title).toContain("Fix CI failure: build-and-test");
      expect(startArgs.body).toContain("Error: Test failed");
    });
  });

  describe("API Route: POST /api/ci-failures/[id]/fix", () => {
    beforeEach(() => {
      spyOn(authUtils, "requireUser").mockResolvedValue({
        user: { id: mockUserId, email: "dev@acme.com" } as any,
        session: {} as any,
      });

      spyOn(rbacModule, "getUserOrgRole").mockResolvedValue("contributor");
    });

    it("returns 400 for an invalid UUID in route params", async () => {
      const req = new NextRequest("http://localhost:3000/api/ci-failures/invalid-uuid/fix", {
        method: "POST",
      });

      const res = await fixRouteHandler(req, {
        params: Promise.resolve({ id: "invalid-uuid" }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Invalid CI failure ID format");
    });

    it("returns 401 when user is unauthenticated", async () => {
      spyOn(authUtils, "requireUser").mockRejectedValue(new Error("Unauthorized"));

      const req = new NextRequest(`http://localhost:3000/api/ci-failures/${mockFailureId}/fix`, {
        method: "POST",
      });

      const res = await fixRouteHandler(req, {
        params: Promise.resolve({ id: mockFailureId }),
      });

      expect(res.status).toBe(401);
    });

    it("returns 403 when user lacks contributor role", async () => {
      spyOn(rbacModule, "getUserOrgRole").mockResolvedValue("viewer");

      spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: () =>
                Promise.resolve([
                  {
                    id: mockFailureId,
                    repoId: mockRepoId,
                    status: "unresolved",
                    orgId: mockOrgId,
                    repoActive: true,
                  },
                ]),
            }),
          }),
        }),
      })) as any);

      const req = new NextRequest(`http://localhost:3000/api/ci-failures/${mockFailureId}/fix`, {
        method: "POST",
      });

      const res = await fixRouteHandler(req, {
        params: Promise.resolve({ id: mockFailureId }),
      });

      expect(res.status).toBe(403);
    });

    it("returns 404 when CI failure does not exist", async () => {
      spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: () => Promise.resolve([]),
            }),
          }),
        }),
      })) as any);

      const req = new NextRequest(`http://localhost:3000/api/ci-failures/${mockFailureId}/fix`, {
        method: "POST",
      });

      const res = await fixRouteHandler(req, {
        params: Promise.resolve({ id: mockFailureId }),
      });

      expect(res.status).toBe(404);
    });
  });
});
