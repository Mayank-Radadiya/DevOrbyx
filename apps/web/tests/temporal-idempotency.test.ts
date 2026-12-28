import { describe, expect, it, spyOn, afterEach, beforeEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as planPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/issues/[issueId]/plan/route";
import { POST as aliasPlanPost } from "../src/app/api/repos/[repoId]/issues/[issueId]/plan/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import {
  setTemporalClient,
  WorkflowIdReusePolicy,
  TERMINAL_RUN_STATUSES,
} from "../src/lib/temporal";
import * as auditLoggerModule from "../src/lib/audit-logger";
import * as rateLimitModule from "../src/lib/rate-limit";
import { useEmptyIpAllowlist } from "./setup/ip-allowlist";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b2222222-2222-2222-2222-222222222222";
const testRepoId = "c3333333-3333-3333-3333-333333333333";
const testIssueId = "d4444444-4444-4444-4444-444444444444";

const mockAuthUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  name: "developer",
  avatarUrl: "https://github.com/developer.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_idempotency_test_123",
  userId: testUserId,
  token: "valid_idempotency_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Idempotency-Tester/1.0",
};

interface StoredRun {
  id: string;
  repoId: string;
  issueId: string;
  status: string;
  triggeredByUserId: string;
  temporalWorkflowId?: string | null;
  createdAt: Date;
}

class MockTemporalCluster {
  public executions = new Map<string, { workflowType: string; options: any; input: any }>();

  createClient() {
    return {
      workflow: {
        start: async (workflowType: string, options: any) => {
          const wid = options.workflowId;
          // Reject duplicate if workflow execution already active with this ID
          if (this.executions.has(wid)) {
            const err = new Error(`Workflow execution already started: ${wid}`);
            (err as any).name = "WorkflowExecutionAlreadyStartedError";
            throw err;
          }
          this.executions.set(wid, {
            workflowType,
            options,
            input: options.args?.[0],
          });
          return {
            workflowId: wid,
            result: async () => ({ status: "completed" }),
          };
        },
        getHandle: (wid: string) => ({
          workflowId: wid,
          result: async () => ({ status: "completed" }),
        }),
      },
    };
  }

  clear() {
    this.executions.clear();
  }
}

describe("Task 155: Temporal Workflow Idempotency Guards", () => {
  useEmptyIpAllowlist(testOrgId);

  const activeSpies: Array<ReturnType<typeof spyOn>> = [];
  let runsStore: StoredRun[] = [];
  let temporalCluster: MockTemporalCluster;

  function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
    activeSpies.push(spy);
    return spy;
  }

  function buildRequest(body: Record<string, unknown> = {}): NextRequest {
    return new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/issues/${testIssueId}/plan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ratelimit-checked": "true",
        },
        body: JSON.stringify(body),
      }
    );
  }

  beforeEach(() => {
    runsStore = [];
    temporalCluster = new MockTemporalCluster();
    setTemporalClient(temporalCluster.createClient() as any);

    trackSpy(
      spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      })
    );

    trackSpy(spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({} as any));

    trackSpy(
      spyOn(rateLimitModule, "checkMultiRateLimit").mockResolvedValue({
        allowed: true,
        limit: 100,
        remaining: 99,
        reset: 0,
        retryAfter: 0,
      })
    );

    // Mock DB operations wired to in-memory runsStore
    trackSpy(
      spyOn(db, "select").mockImplementation(((fields?: any) => {
        // 1. RBAC query (getUserMemberships / getUserOrgRole)
        if (fields && fields.role) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "contributor" }],
              }),
            }),
          };
        }

        // 2. Repo + Issue lookup query (innerJoin)
        if (fields && (fields.issueTitle || fields.repoId)) {
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [
                    {
                      repoId: testRepoId,
                      issueTitle: "Test Issue Title",
                      issueBody: "Test Issue Description",
                    },
                  ],
                }),
              }),
            }),
          };
        }

        // 3. Repo standalone lookup (for spec-path alias route)
        if (fields && fields.isActive) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: testRepoId,
                    orgId: testOrgId,
                    isActive: true,
                  },
                ],
              }),
            }),
          };
        }

        // 4. Runs query (active run check / in-progress run lookup)
        return {
          from: () => ({
            where: (_clause: any) => ({
              orderBy: () => ({
                limit: async (limitCount: number) => {
                  // Filter runs for the issue
                  const matchingRuns = runsStore
                    .filter((r) => r.issueId === testIssueId)
                    .filter((r) => !TERMINAL_RUN_STATUSES.has(r.status))
                    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
                  return matchingRuns.slice(0, limitCount);
                },
              }),
              limit: async (limitCount: number) => {
                const matchingRuns = runsStore
                  .filter((r) => r.issueId === testIssueId)
                  .filter((r) => !TERMINAL_RUN_STATUSES.has(r.status));
                return matchingRuns.slice(0, limitCount);
              },
            }),
          }),
        };
      }) as never)
    );

    trackSpy(
      spyOn(db, "insert").mockImplementation((() => ({
        values: (val: any) => ({
          returning: async () => {
            const newRun: StoredRun = {
              id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              repoId: val.repoId,
              issueId: val.issueId,
              status: val.status || "queued",
              triggeredByUserId: val.triggeredByUserId,
              temporalWorkflowId: null,
              createdAt: new Date(),
            };
            runsStore.push(newRun);
            return [{ id: newRun.id }];
          },
        }),
      })) as never)
    );

    trackSpy(
      spyOn(db, "update").mockImplementation((() => ({
        set: (updateValues: any) => ({
          where: async () => {
            if (runsStore.length > 0 && updateValues.temporalWorkflowId) {
              runsStore[runsStore.length - 1].temporalWorkflowId = updateValues.temporalWorkflowId;
            }
            return [{ id: runsStore[runsStore.length - 1]?.id }];
          },
        }),
      })) as never)
    );

    trackSpy(
      spyOn(db, "delete").mockImplementation((() => ({
        where: async (_condition: any) => {
          // Removes the most recently inserted run on rollback
          const popped = runsStore.pop();
          return popped ? [popped] : [];
        },
      })) as never)
    );
  });

  afterEach(() => {
    while (activeSpies.length > 0) {
      activeSpies.pop()?.mockRestore();
    }
    setTemporalClient(null);
  });

  it("successfully initiates a run and Temporal workflow with deterministic WorkflowId", async () => {
    const req = buildRequest();
    const res = await planPost(req, {
      params: Promise.resolve({
        orgId: testOrgId,
        repoId: testRepoId,
        issueId: testIssueId,
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.runId).toBeDefined();

    // Verify deterministic WorkflowId run-issue-${issueId}
    const expectedWid = `run-issue-${testIssueId}`;
    expect(temporalCluster.executions.has(expectedWid)).toBe(true);
    const execution = temporalCluster.executions.get(expectedWid);
    expect(execution?.options.workflowIdReusePolicy).toBe(
      WorkflowIdReusePolicy.WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE
    );

    // Verify run stored in DB with temporalWorkflowId
    expect(runsStore.length).toBe(1);
    expect(runsStore[0].temporalWorkflowId).toBe(expectedWid);
  });

  it("pre-flight check: returns 409 Conflict if an active run exists for the issue", async () => {
    // Seed an active run (e.g. status: plan_generating)
    const existingRunId = "run-active-1234";
    runsStore.push({
      id: existingRunId,
      repoId: testRepoId,
      issueId: testIssueId,
      status: "plan_generating",
      triggeredByUserId: testUserId,
      temporalWorkflowId: `run-issue-${testIssueId}`,
      createdAt: new Date(Date.now() - 60000),
    });

    const req = buildRequest();
    const res = await planPost(req, {
      params: Promise.resolve({
        orgId: testOrgId,
        repoId: testRepoId,
        issueId: testIssueId,
      }),
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("already in progress");
    expect(body.run_id).toBe(existingRunId);
    expect(body.runId).toBe(existingRunId);
    expect(body.status).toBe("plan_generating");

    // Verify no new workflow execution was initiated in Temporal
    expect(temporalCluster.executions.size).toBe(0);
    // Runs store should still only contain the 1 initial run
    expect(runsStore.length).toBe(1);
  });

  it("pre-flight check: blocks other active non-terminal statuses (queued, awaiting_approval, executing, paused_budget_exceeded)", async () => {
    const activeStatuses = ["queued", "awaiting_approval", "executing", "paused_budget_exceeded"];

    for (const status of activeStatuses) {
      runsStore = [
        {
          id: `run-${status}`,
          repoId: testRepoId,
          issueId: testIssueId,
          status,
          triggeredByUserId: testUserId,
          temporalWorkflowId: `run-issue-${testIssueId}`,
          createdAt: new Date(),
        },
      ];

      const req = buildRequest();
      const res = await planPost(req, {
        params: Promise.resolve({
          orgId: testOrgId,
          repoId: testRepoId,
          issueId: testIssueId,
        }),
      });

      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.run_id).toBe(`run-${status}`);
    }
  });

  it("retries on terminal states: allows starting a new run when previous runs are terminal (completed, cancelled, rejected, test_failed, auto_rejected, human_takeover)", async () => {
    const terminalStatuses = [
      "completed",
      "cancelled",
      "rejected",
      "test_failed",
      "auto_rejected",
      "human_takeover",
      "paused_rogue_agent_rollback",
    ];

    for (const status of terminalStatuses) {
      // Clear previous execution and seed a terminal run
      temporalCluster.clear();
      runsStore = [
        {
          id: `run-prev-${status}`,
          repoId: testRepoId,
          issueId: testIssueId,
          status,
          triggeredByUserId: testUserId,
          temporalWorkflowId: `run-issue-${testIssueId}`,
          createdAt: new Date(Date.now() - 100000),
        },
      ];

      const req = buildRequest();
      const res = await planPost(req, {
        params: Promise.resolve({
          orgId: testOrgId,
          repoId: testRepoId,
          issueId: testIssueId,
        }),
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.runId).toBeDefined();
      expect(body.runId).not.toBe(`run-prev-${status}`);

      // Successfully started workflow execution
      expect(temporalCluster.executions.size).toBe(1);
    }
  });

  it("The Concurrent Dispatch Test: Promise.all() fires two identical POST requests simultaneously; exactly one succeeds and one returns 409", async () => {
    // 0 active runs in DB initially
    expect(runsStore.length).toBe(0);

    const req1 = buildRequest();
    const req2 = buildRequest();

    const [res1, res2] = await Promise.all([
      planPost(req1, {
        params: Promise.resolve({
          orgId: testOrgId,
          repoId: testRepoId,
          issueId: testIssueId,
        }),
      }),
      planPost(req2, {
        params: Promise.resolve({
          orgId: testOrgId,
          repoId: testRepoId,
          issueId: testIssueId,
        }),
      }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const successRes = res1.status === 201 ? res1 : res2;
    const conflictRes = res1.status === 409 ? res1 : res2;

    const successBody = await successRes.json();
    const conflictBody = await conflictRes.json();

    expect(successBody.success).toBe(true);
    expect(successBody.runId).toBeDefined();

    expect(conflictBody.error).toBeDefined();
    // Verify conflict response returns run_id
    expect(conflictBody.run_id || conflictBody.runId).toBeDefined();

    // Verify EXACTLY ONE workflow execution exists in mock Temporal cluster
    expect(temporalCluster.executions.size).toBe(1);
    expect(temporalCluster.executions.has(`run-issue-${testIssueId}`)).toBe(true);

    // Verify EXACTLY ONE active run row exists in the database
    const activeRuns = runsStore.filter((r) => !TERMINAL_RUN_STATUSES.has(r.status));
    expect(activeRuns.length).toBe(1);
  });

  it("graceful error handling: catches Temporal WorkflowExecutionAlreadyStartedError and returns 409 without crashing", async () => {
    // Simulate race condition where Temporal client throws WorkflowExecutionAlreadyStartedError
    const conflictClient = {
      workflow: {
        start: async () => {
          const err = new Error("Workflow execution already started: run-issue-" + testIssueId);
          (err as any).name = "WorkflowExecutionAlreadyStartedError";
          throw err;
        },
        getHandle: (wid: string) => ({ workflowId: wid }),
      },
    };
    setTemporalClient(conflictClient as any);

    const req = buildRequest();
    const res = await planPost(req, {
      params: Promise.resolve({
        orgId: testOrgId,
        repoId: testRepoId,
        issueId: testIssueId,
      }),
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("already active");
    expect(body.run_id).toBeDefined();

    // Verify tentative run was rolled back/deleted
    expect(runsStore.length).toBe(0);
  });

  it("spec-path alias route (/api/repos/:repoId/issues/:issueId/plan) resolves orgId and enforces idempotency", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/repos/${testRepoId}/issues/${testIssueId}/plan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ratelimit-checked": "true",
        },
        body: JSON.stringify({}),
      }
    );

    const res = await aliasPlanPost(req, {
      params: Promise.resolve({
        repoId: testRepoId,
        issueId: testIssueId,
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(temporalCluster.executions.size).toBe(1);

    // Call again -> 409 Conflict
    const req2 = new NextRequest(
      `http://localhost:3000/api/repos/${testRepoId}/issues/${testIssueId}/plan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-ratelimit-checked": "true",
        },
        body: JSON.stringify({}),
      }
    );

    const res2 = await aliasPlanPost(req2, {
      params: Promise.resolve({
        repoId: testRepoId,
        issueId: testIssueId,
      }),
    });

    expect(res2.status).toBe(409);
  });
});
