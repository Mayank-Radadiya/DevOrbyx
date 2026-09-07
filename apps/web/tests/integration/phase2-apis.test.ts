import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { auth } from "../../src/lib/auth";
import { db, ciFailures, issues, orgs, repos, SYSTEM_ACTOR_EMAIL } from "../../src/db";
import { resetRateLimitStore } from "../../src/lib/rate-limit";
import { installRedisMocks, resetRedisMocks } from "../setup/redis-mock";
import * as temporalModule from "../../src/lib/temporal";
import * as auditModule from "../../src/lib/audit-logger";
import * as githubModule from "../../src/lib/github";
import { handleWorkflowRunEvent } from "../../src/lib/webhooks/ci_failures";
import { handlePullRequestReviewEvent } from "../../src/lib/webhooks/pull_request_review";
import { dispatchAutoRebase } from "../../src/lib/webhooks/push";
import { dispatchCiFix } from "../../src/lib/ci/ci-fix-service";
import { POST as approvePost } from "../../src/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/approve/route";
import { GET as auditExportGet } from "../../src/app/api/orgs/[orgId]/audit-export/route";

/**
 * Task 200: Phase 2 integration tests (web slice).
 *
 * Covers the API-to-Temporal-to-Database seams for: ChatOps approval,
 * CI-fix dispatch, audit export, PR negotiation webhook, and auto-rebase
 * dispatch. PR preview lifecycle + public claim/sponsored-budget flows have
 * no handlers yet (see BLOCKER notes) and are pinned as skipped contracts.
 *
 * Conventions follow tests/integration/api_hardening.test.ts (redis mocks,
 * in-memory rate limit) and tests/ci-fix-dispatch.test.ts (db chain mocks).
 * All GitHub/Resend/Slack I/O is mocked — no live network.
 */

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const activeSpies: Array<ReturnType<typeof spyOn>> = [];
function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
  activeSpies.push(spy);
  return spy;
}

const ownerUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testRunId = "d1111111-1111-1111-1111-111111111111";
const testFailureId = "f1111111-1111-1111-1111-111111111111";
const testIssueId = "e1111111-1111-1111-1111-111111111111";

const mockAuthUser = {
  id: ownerUserId,
  email: "owner@acme.com",
  name: "owner",
  avatarUrl: "https://github.com/owner.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};
const mockAuthSession = {
  id: "sess_phase2_integration",
  userId: ownerUserId,
  token: "phase2_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Phase2-Tester/1.0",
};

function mockSession() {
  trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
    user: mockAuthUser,
    session: mockAuthSession,
  } as never);
}

/** First db.select call in withRole routes: getUserOrgRole lookup. */
function roleChain(role: string | null) {
  return {
    from: () => ({
      where: () => ({
        limit: async () => (role ? [{ orgId: testOrgId, role }] : []),
      }),
    }),
  };
}

const mockRepo = {
  id: testRepoId,
  orgId: testOrgId,
  githubRepoId: "987654321",
  fullName: "acme/demo",
  defaultBranch: "main",
  isActive: true,
};

beforeEach(() => {
  resetRateLimitStore();
  resetRedisMocks();
  installRedisMocks();
});

afterEach(() => {
  while (activeSpies.length > 0) {
    activeSpies.pop()?.mockRestore();
  }
  resetRedisMocks();
  resetRateLimitStore();
});

describe("Phase 2: ChatOps approval routes to Temporal signal", () => {
  // Contract for the missing issue_comment parser (BLOCKER: no
  // issue_comment handler in webhook-router.ts). When it lands it must emit
  // this shape; the approve route below is the signal target it must call.
  const APPROVE_COMMENT_RE = /^\/devorbit\s+approve\s+([0-9a-f-]{36})\s*$/i;

  function mockApproveDb(runStatus: string) {
    let calls = 0;
    const updates: Array<{ table: unknown; values: unknown }> = [];
    trackSpy(spyOn(db, "select")).mockImplementation((() => {
      calls++;
      if (calls === 1) return roleChain("maintainer");
      return {
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [{ id: testRunId, status: runStatus }],
            }),
          }),
        }),
      };
    }) as never);
    trackSpy(spyOn(db, "update")).mockImplementation(((table: unknown) => ({
      set: (values: unknown) => ({
        where: async () => {
          updates.push({ table, values });
          return [];
        },
      }),
    })) as never);
    return { updates };
  }

  function approveReq() {
    return new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/approve`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved: true, userId: ownerUserId }),
      }
    );
  }

  function approveParams() {
    return {
      params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
    };
  }

  it("parses '/devorbit approve <runId>' and signals the Temporal approval", async () => {
    const comment = `/devorbit approve ${testRunId}`;
    const match = comment.match(APPROVE_COMMENT_RE);
    expect(match?.[1]).toBe(testRunId);
    // Non-commands must not route to approval.
    expect("/devorbit status".match(APPROVE_COMMENT_RE)).toBeNull();
    expect("looks good, approve please".match(APPROVE_COMMENT_RE)).toBeNull();

    mockSession();
    const { updates } = mockApproveDb("awaiting_approval");
    const signalSpy = trackSpy(
      spyOn(temporalModule, "signalRunWorkflow").mockResolvedValue(undefined)
    );
    const auditSpy = trackSpy(
      spyOn(auditModule, "logAuditAction").mockResolvedValue({ id: "audit_1" } as never)
    );

    const res = await approvePost(approveReq(), approveParams());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, status: "approved" });

    // Temporal approval signal asserted.
    expect(signalSpy).toHaveBeenCalledTimes(1);
    expect(signalSpy.mock.calls[0][0]).toBe(testRunId);
    expect(signalSpy.mock.calls[0][1]).toBe("approve");
    // DB state transition asserted.
    expect(updates).toHaveLength(1);
    expect(updates[0].values).toEqual(
      expect.objectContaining({ status: "approved", approvedByUserId: ownerUserId })
    );
    // Audit trail asserted.
    expect(auditSpy).toHaveBeenCalledTimes(1);
    expect(auditSpy.mock.calls[0][0]).toEqual(
      expect.objectContaining({ action: "run.approved", targetId: testRunId })
    );
  });

  it("second approve after approval is a 409 with no extra signal (idempotent)", async () => {
    mockSession();
    mockApproveDb("approved");
    const signalSpy = trackSpy(
      spyOn(temporalModule, "signalRunWorkflow").mockResolvedValue(undefined)
    );

    const res = await approvePost(approveReq(), approveParams());
    expect(res.status).toBe(409);
    expect(signalSpy).not.toHaveBeenCalled();
  });

  it("unauthenticated approve comment is rejected (claim-gating holds)", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue(null as never);
    const signalSpy = trackSpy(
      spyOn(temporalModule, "signalRunWorkflow").mockResolvedValue(undefined)
    );

    const res = await approvePost(approveReq(), approveParams());
    expect(res.status).toBe(401);
    expect(signalSpy).not.toHaveBeenCalled();
  });
});

describe("Phase 2: CI fix dispatch (webhook ingest -> extract -> dispatch)", () => {
  const failurePayload = {
    action: "completed",
    workflow_run: {
      id: 987654321,
      name: "build-and-test",
      head_sha: "abc123def4567890abcdef1234567890abcd12ef",
      head_branch: "feature/auth-fix",
      conclusion: "failure",
      html_url: "https://github.com/acme/demo/actions/runs/987654321",
    },
    repository: { id: 987654321, full_name: "acme/demo" },
  };

  const mockCiFailure = {
    id: testFailureId,
    repoId: testRepoId,
    externalRunId: "workflow_run:987654321",
    eventType: "workflow_run",
    jobName: "build-and-test",
    commitSha: "abc123def4567890abcdef1234567890abcd12ef",
    branchName: "feature/auth-fix",
    logUrl: "https://github.com/acme/demo/actions/runs/987654321",
    status: "unresolved",
  };

  function mockFailureInsert() {
    const captured: Array<{ table: unknown; values: unknown }> = [];
    trackSpy(spyOn(db, "select")).mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [mockRepo],
        }),
      }),
    })) as never);
    trackSpy(spyOn(db, "insert")).mockImplementation(((table: unknown) => ({
      values: (values: unknown) => {
        captured.push({ table, values });
        return { onConflictDoNothing: async () => ({}) };
      },
    })) as never);
    return { captured };
  }

  it("workflow_run.completed failure webhook persists a failure row (idempotent external id)", async () => {
    const { captured } = mockFailureInsert();

    const first = await handleWorkflowRunEvent(failurePayload as never);
    expect(first.status).toBe("processed");
    expect(first.externalRunId).toBe("workflow_run:987654321");
    expect(first.repoId).toBe(testRepoId);
    expect(first.orgId).toBe(testOrgId);

    // Redelivery hits the same unique external id — no duplicate row.
    const second = await handleWorkflowRunEvent(failurePayload as never);
    expect(second.status).toBe("processed");
    expect(second.externalRunId).toBe("workflow_run:987654321");

    const row = captured.find((c) => c.table === ciFailures);
    expect(row).toBeDefined();
    expect(row!.values).toEqual(
      expect.objectContaining({
        repoId: testRepoId,
        externalRunId: "workflow_run:987654321",
        eventType: "workflow_run",
        commitSha: "abc123def4567890abcdef1234567890abcd12ef",
        branchName: "feature/auth-fix",
        status: "unresolved",
      })
    );
  });

  it("non-failure workflow_run conclusions are ignored without writes", async () => {
    const { captured } = mockFailureInsert();
    const res = await handleWorkflowRunEvent({
      ...failurePayload,
      workflow_run: { ...failurePayload.workflow_run, conclusion: "success" },
    } as never);
    expect(res.status).toBe("ignored");
    expect(captured).toHaveLength(0);
  });

  it("dispatch extracts GitHub logs and starts the standard run workflow", async () => {
    const rawLog = [
      "[INFO] build ok",
      "=== RUN   TestAuthMiddleware",
      "    auth_test.go:128: Error: Test failed: Expected status 200 but received 500",
      "--- FAIL: TestAuthMiddleware (0.42s)",
      "Process exited with code 1",
    ].join("\n");

    const fakeOctokit = {
      rest: {
        actions: {
          listJobsForWorkflowRun: async () => ({
            data: { jobs: [{ id: 555, name: "build-and-test", conclusion: "failure" }] },
          }),
          downloadJobLogsForWorkflowRun: async () => ({ data: rawLog }),
        },
      },
    };
    trackSpy(spyOn(githubModule, "getInstallationOctokit").mockReturnValue(fakeOctokit as never));

    const inserted: Array<{ table: unknown; row: unknown }> = [];
    const updated: Array<{ table: unknown; values: unknown }> = [];
    trackSpy(spyOn(db, "select")).mockImplementation(((_fields: unknown) => ({
      from: (table: unknown) => ({
        where: () => ({
          limit: async () => {
            if (table === ciFailures) return [mockCiFailure];
            if (table === repos)
              return [
                {
                  id: testRepoId,
                  orgId: testOrgId,
                  fullName: "acme/demo",
                  isActive: true,
                },
              ];
            if (table === orgs) return [{ id: testOrgId, githubInstallationId: 12345 }];
            return [];
          },
          then: (resolve: (v: unknown[]) => unknown) => resolve([{ minNum: -3 }]),
        }),
      }),
    })) as never);
    trackSpy(spyOn(db, "insert")).mockImplementation(((table: unknown) => ({
      values: (row: unknown) => {
        inserted.push({ table, row });
        return {
          returning: async () => [{ id: table === issues ? testIssueId : testRunId }],
        };
      },
    })) as never);
    trackSpy(spyOn(db, "update")).mockImplementation(((table: unknown) => ({
      set: (values: unknown) => ({
        where: async () => {
          updated.push({ table, values });
          return [];
        },
      }),
    })) as never);
    const startSpy = trackSpy(
      spyOn(temporalModule, "startRunWorkflow").mockResolvedValue({
        workflowId: "wf-ci-fix-1",
      } as never)
    );
    const auditSpy = trackSpy(
      spyOn(auditModule, "logAuditAction").mockResolvedValue({ id: "audit_2" } as never)
    );

    // No mockRawLogs: forces the real Octokit extraction path.
    const result = await dispatchCiFix({ ciFailureId: testFailureId, userId: ownerUserId });

    expect(result.success).toBe(true);
    expect(result.runId).toBe(testRunId);
    expect(result.issueId).toBe(testIssueId);
    expect(result.workflowId).toBe("wf-ci-fix-1");

    // Logs extracted from GitHub land in the synthetic issue body.
    const issueInsert = inserted.find((r) => r.table === issues);
    expect(issueInsert).toBeDefined();
    const body = (issueInsert!.row as { body: string }).body;
    expect(body).toContain("Error: Test failed: Expected status 200 but received 500");
    expect(body).toContain("Process exited with code 1");

    // Standard run workflow dispatched for the synthetic issue.
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(startSpy.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        runId: testRunId,
        repoId: testRepoId,
        orgId: testOrgId,
        issueId: testIssueId,
        ciFailureId: testFailureId,
        isSynthetic: true,
        triggeredByUserId: ownerUserId,
      })
    );

    // Failure row moved to fixing + audit emitted.
    const fixUpdate = updated.find((u) => u.table === ciFailures);
    expect(fixUpdate?.values).toEqual(expect.objectContaining({ status: "fixing" }));
    expect(auditSpy.mock.calls[0][0]).toEqual(
      expect.objectContaining({ action: "ci_failure.fix_dispatched" })
    );
  });
});

describe("Phase 2: audit export structural formatting", () => {
  function mockLedger(role: string | null, batches: unknown[][]) {
    let calls = 0;
    let batch = 0;
    trackSpy(spyOn(db, "select")).mockImplementation((() => {
      calls++;
      if (calls === 1) return roleChain(role);
      return {
        from: () => ({
          innerJoin: () => ({
            leftJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    offset: async () => batches[batch++] ?? [],
                  }),
                }),
              }),
            }),
          }),
        }),
      };
    }) as never);
  }

  function ledgerRow(i: number, overrides: Record<string, unknown> = {}) {
    return {
      runId: `run-a-${i}`,
      repoId: "repo-a",
      authorizerUserId: ownerUserId,
      approverEmail: "owner@acme.com",
      plan: { steps: [{ action: "apply_patch", files: ["src/index.ts"] }] },
      totalCost: "1.25",
      status: "completed",
      createdAt: new Date("2026-08-22T10:00:00Z"),
      changes: "Edited src/index.ts; Ran tests",
      ...overrides,
    };
  }

  function exportReq(query: string) {
    return new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-export${query}`, {
      method: "GET",
    });
  }

  function exportParams() {
    return { params: Promise.resolve({ orgId: testOrgId }) };
  }

  it("JSON export carries full ledger content with stable keys", async () => {
    mockSession();
    mockLedger("owner", [[ledgerRow(1), ledgerRow(2)]]);

    const res = await auditExportGet(
      exportReq("?from=2026-08-01&to=2026-08-31&format=json"),
      exportParams()
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/json");

    const payload = (await res.json()) as Array<Record<string, unknown>>;
    expect(payload).toHaveLength(2);
    expect(Object.keys(payload[0]).sort()).toEqual(
      ["authorizer", "changes", "cost", "created_at", "outcome", "plan", "run_id"].sort()
    );
    expect(payload[0]).toEqual(
      expect.objectContaining({
        run_id: "run-a-1",
        authorizer: "owner@acme.com",
        outcome: "completed",
        created_at: "2026-08-22T10:00:00.000Z",
      })
    );
    expect(payload[0].plan).toEqual({
      steps: [{ action: "apply_patch", files: ["src/index.ts"] }],
    });
  });

  it("CSV export uses exact header, escapes fields, falls back to system actor", async () => {
    mockSession();
    mockLedger("owner", [
      [
        ledgerRow(1, { changes: 'Edited "auth.ts", fixed login', approverEmail: null }),
        ledgerRow(2),
      ],
    ]);

    const res = await auditExportGet(
      exportReq("?from=2026-08-01&to=2026-08-31&format=csv"),
      exportParams()
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");

    const lines = (await res.text()).split("\n");
    expect(lines[0]).toBe("run_id,authorizer,plan,changes,cost,outcome,created_at");
    expect(lines).toHaveLength(3);
    // Comma + quotes escaped per RFC 4180; null approver falls back.
    expect(lines[1]).toContain('"Edited ""auth.ts"", fixed login"');
    expect(lines[1]).toContain(SYSTEM_ACTOR_EMAIL);
    expect(lines[2]).toContain("run-a-2");
  });

  it("rejects unknown format with 400", async () => {
    mockSession();
    mockLedger("owner", [[]]);

    const res = await auditExportGet(
      exportReq("?from=2026-08-01&to=2026-08-31&format=xml"),
      exportParams()
    );
    expect(res.status).toBe(400);
  });
});

describe("Phase 2: AI PR negotiation webhook", () => {
  const mockNegotiationRepo = { ...mockRepo };

  function reviewPayload(overrides: Record<string, unknown> = {}) {
    return {
      action: "submitted",
      review: {
        id: 101,
        user: { login: "reviewer-ada" },
        state: "changes_requested",
        submitted_at: "2026-08-22T11:05:00Z",
      },
      pull_request: {
        number: 42,
        created_at: "2026-08-22T10:00:00Z",
        user: { login: "author-grace" },
      },
      repository: { id: 987654321, full_name: "acme/demo" },
      ...overrides,
    };
  }

  function mockReviewDb() {
    const inserted: unknown[] = [];
    trackSpy(spyOn(db, "select")).mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [mockNegotiationRepo],
        }),
      }),
    })) as never);
    trackSpy(spyOn(db, "insert")).mockImplementation((() => ({
      values: (values: unknown) => {
        inserted.push(values);
        return { onConflictDoUpdate: async () => ({}) };
      },
    })) as never);
    return { inserted };
  }

  it("submitted review comment records turnaround for fix generation to consume", async () => {
    const { inserted } = mockReviewDb();
    const res = await handlePullRequestReviewEvent(reviewPayload() as never);

    expect(res.status).toBe("processed");
    expect(res.repoId).toBe(testRepoId);
    expect(res.prNumber).toBe(42);
    expect(res.reviewDurationMinutes).toBe(65);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toEqual(
      expect.objectContaining({ repoId: testRepoId, prNumber: 42, reviewDurationMinutes: 65 })
    );
  });

  it("author self-review does not start the negotiation clock", async () => {
    const { inserted } = mockReviewDb();
    const res = await handlePullRequestReviewEvent(
      reviewPayload({
        review: {
          id: 102,
          user: { login: "author-grace" },
          state: "commented",
          submitted_at: "2026-08-22T11:05:00Z",
        },
      }) as never
    );
    expect(res.status).toBe("ignored");
    expect(inserted).toHaveLength(0);
  });

  it.skip("BLOCKER: review-comment fix generation + commit push — no negotiation handler exists (pull_request_review.ts only records metrics)", async () => {});
});

describe("Phase 2: auto-rebase dispatch on base movement", () => {
  const branches = [
    { runId: "run-1", branchName: "devorbyx/fix-a", prNumber: 11 },
    { runId: "run-2", branchName: "devorbyx/fix-b", prNumber: 12 },
  ];

  function mockBranches(rows: unknown[]) {
    trackSpy(spyOn(db, "select")).mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => rows,
        }),
      }),
    })) as never);
  }

  it("dispatches one RebaseWorkflow per active AI branch with staggered indexes", async () => {
    mockBranches(branches);
    const rebaseSpy = trackSpy(
      spyOn(temporalModule, "startRebaseWorkflow").mockResolvedValue(undefined as never)
    );

    const result = await dispatchAutoRebase({
      repoId: testRepoId,
      orgId: testOrgId,
      repoFullName: "acme/demo",
      baseSha: "deadbeef1234567890abcdef1234567890abcd12",
    });

    expect(result).toEqual({ dispatched: 2, skipped: 0 });
    expect(rebaseSpy).toHaveBeenCalledTimes(2);
    expect(rebaseSpy.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        runId: "run-1",
        branchName: "devorbyx/fix-a",
        prNumber: 11,
        baseSha: "deadbeef1234567890abcdef1234567890abcd12",
        staggerIndex: 0,
      })
    );
    expect(rebaseSpy.mock.calls[1][0]).toEqual(
      expect.objectContaining({ runId: "run-2", staggerIndex: 1 })
    );
  });

  it("no active branches dispatches nothing", async () => {
    mockBranches([]);
    const rebaseSpy = trackSpy(
      spyOn(temporalModule, "startRebaseWorkflow").mockResolvedValue(undefined as never)
    );

    const result = await dispatchAutoRebase({
      repoId: testRepoId,
      orgId: testOrgId,
      repoFullName: "acme/demo",
      baseSha: "deadbeef1234567890abcdef1234567890abcd12",
    });

    expect(result).toEqual({ dispatched: 0, skipped: 0 });
    expect(rebaseSpy).not.toHaveBeenCalled();
  });
});

describe("Phase 2: public claim flow + sponsored budgets", () => {
  it.skip("BLOCKER: unauthenticated discovery of AI-solvable issues — no public discovery endpoint exists", async () => {});
  it.skip("BLOCKER: authenticated claim + sponsored compute budget — no claim/sponsor handler exists", async () => {});
});

describe("Phase 2: PR preview lifecycle", () => {
  it.skip("BLOCKER: preview provisioning on PR open — no preview environment handler exists", async () => {});
  it.skip("BLOCKER: preview auto-teardown on PR close — no preview environment handler exists", async () => {});
});
