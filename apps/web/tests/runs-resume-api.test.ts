import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as resumePost } from "../src/app/api/runs/[runId]/resume/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import * as temporalModule from "../src/lib/temporal";
import * as auditLoggerModule from "../src/lib/audit-logger";
import { useEmptyIpAllowlist } from "./setup/ip-allowlist";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b2222222-2222-2222-2222-222222222222";
const testRepoId = "c3333333-3333-3333-3333-333333333333";
const testRunId = "d4444444-4444-4444-4444-444444444444";

const mockAuthUser = {
  id: testUserId,
  email: "maintainer@devorbit.com",
  name: "maintainer",
  avatarUrl: "https://github.com/maintainer.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_resume_test_123",
  userId: testUserId,
  token: "valid_resume_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Resume-Tester/1.0",
};

const activeSpies: Array<ReturnType<typeof spyOn>> = [];

function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
  activeSpies.push(spy);
  return spy;
}

describe("Task 162: Resume Run API (POST /api/runs/:runId/resume)", () => {
  useEmptyIpAllowlist(testOrgId);

  afterEach(() => {
    while (activeSpies.length > 0) {
      activeSpies.pop()?.mockRestore();
    }
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue(null as never);

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/resume`, {
      method: "POST",
    });

    const res = await resumePost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toContain("Unauthorized");
  });

  it("returns 403 Forbidden if user has insufficient role (contributor vs maintainer)", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId }],
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "contributor" }],
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/resume`, {
      method: "POST",
    });

    const res = await resumePost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain("Forbidden");
  });

  it("returns 403 Forbidden if user has viewer role", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId }],
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "viewer" }],
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/resume`, {
      method: "POST",
    });

    const res = await resumePost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain("Forbidden");
  });

  it("returns 400 or 403 if runId is invalid UUID format", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const req = new NextRequest("http://localhost:3000/api/runs/not-a-uuid/resume", {
      method: "POST",
    });

    const res = await resumePost(req, {
      params: Promise.resolve({ runId: "not-a-uuid" }),
    });

    // extractOrgId in withRole returns null for invalid UUID leading to 403 Forbidden
    expect([400, 403]).toContain(res.status);
  });

  it("returns 404 Not Found if run does not exist", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    let selectCallCount = 0;
    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
            innerJoin: () => ({
              where: () => ({
                limit: async () => {
                  selectCallCount++;
                  if (selectCallCount === 1) {
                    return [{ orgId: testOrgId }];
                  }
                  return [];
                },
              }),
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/resume`, {
      method: "POST",
    });

    const res = await resumePost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toContain("Run not found");
  });

  it("returns 409 Conflict if run is not in paused_budget_exceeded state (e.g. executing)", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    let selectCallCount = 0;
    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
            innerJoin: () => ({
              where: () => ({
                limit: async () => {
                  selectCallCount++;
                  if (selectCallCount === 1) {
                    return [{ orgId: testOrgId }];
                  }
                  return [
                    {
                      id: testRunId,
                      status: "executing",
                      branchName: "devorbit/run-d4444444",
                      temporalWorkflowId: `run-${testRunId}`,
                      repoId: testRepoId,
                      orgId: testOrgId,
                    },
                  ];
                },
              }),
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/resume`, {
      method: "POST",
    });

    const res = await resumePost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("paused_budget_exceeded");
  });

  it("returns 409 Conflict if Temporal workflow is no longer active", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    let selectCallCount = 0;
    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
            innerJoin: () => ({
              where: () => ({
                limit: async () => {
                  selectCallCount++;
                  if (selectCallCount === 1) {
                    return [{ orgId: testOrgId }];
                  }
                  return [
                    {
                      id: testRunId,
                      status: "paused_budget_exceeded",
                      branchName: "devorbit/run-d4444444",
                      temporalWorkflowId: `run-${testRunId}`,
                      repoId: testRepoId,
                      orgId: testOrgId,
                    },
                  ];
                },
              }),
            }),
          }),
        }) as never
    );

    trackSpy(spyOn(temporalModule, "signalRunWorkflow")).mockImplementation(async () => {
      const error = new Error("Workflow execution not found");
      error.name = "WorkflowNotFoundError";
      throw error;
    });

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/resume`, {
      method: "POST",
    });

    const res = await resumePost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("no longer active");
  });

  it("successfully resumes run: signals Temporal with resume_run, updates DB to executing, logs events and audit", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    let selectCallCount = 0;
    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
            innerJoin: () => ({
              where: () => ({
                limit: async () => {
                  selectCallCount++;
                  if (selectCallCount === 1) {
                    return [{ orgId: testOrgId }];
                  }
                  return [
                    {
                      id: testRunId,
                      status: "paused_budget_exceeded",
                      branchName: "devorbit/run-d4444444",
                      temporalWorkflowId: `run-${testRunId}`,
                      repoId: testRepoId,
                      orgId: testOrgId,
                    },
                  ];
                },
              }),
            }),
          }),
        }) as never
    );

    const signalSpy = trackSpy(
      spyOn(temporalModule, "signalRunWorkflow").mockImplementation(async () => {})
    );

    let updatedStatus: string | undefined;
    trackSpy(spyOn(db, "update")).mockImplementation(
      () =>
        ({
          set: (vals: Record<string, unknown>) => {
            updatedStatus = vals.status as string;
            return {
              where: async () => [],
            };
          },
        }) as never
    );

    let insertedEvent: Record<string, unknown> | undefined;
    trackSpy(spyOn(db, "insert")).mockImplementation(
      () =>
        ({
          values: (vals: Record<string, unknown>) => {
            insertedEvent = vals;
            return Promise.resolve();
          },
        }) as never
    );

    let loggedAuditAction: unknown;
    trackSpy(
      spyOn(auditLoggerModule, "logAuditAction").mockImplementation(async (entry) => {
        loggedAuditAction = entry;
        return { success: true };
      })
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/resume`, {
      method: "POST",
    });

    const res = await resumePost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe("executing");
    expect(body.runId).toBe(testRunId);

    // Verify Temporal signal
    expect(signalSpy).toHaveBeenCalledTimes(1);
    expect(signalSpy).toHaveBeenCalledWith(`run-${testRunId}`, "resume_run", testUserId);

    // Verify DB update
    expect(updatedStatus).toBe("executing");

    // Verify event log
    expect(insertedEvent).toBeDefined();
    expect(insertedEvent?.runId).toBe(testRunId);
    expect(insertedEvent?.eventType).toBe("run_resumed");
    expect(insertedEvent?.actorId).toBe(testUserId);

    // Verify audit log
    expect(loggedAuditAction).toBeDefined();
    const auditRecord = loggedAuditAction as Record<string, unknown>;
    expect(auditRecord.action).toBe("run.resumed");
    expect(auditRecord.targetId).toBe(testRunId);
    expect(auditRecord.actorId).toBe(testUserId);
  });

  it("authorizes owner to resume run (hierarchical RBAC)", async () => {
    const ownerUserId = "a9999999-9999-9999-9999-999999999999";
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: { ...mockAuthUser, id: ownerUserId },
      session: { ...mockAuthSession, userId: ownerUserId },
    });

    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: testRunId,
                    status: "paused_budget_exceeded",
                    branchName: "devorbit/run-d4444444",
                    temporalWorkflowId: `run-${testRunId}`,
                    repoId: testRepoId,
                    orgId: testOrgId,
                  },
                ],
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "owner" }],
            }),
          }),
        }) as never
    );

    trackSpy(spyOn(temporalModule, "signalRunWorkflow")).mockImplementation(async () => {});
    trackSpy(spyOn(db, "update")).mockImplementation(
      () =>
        ({
          set: () => ({
            where: async () => [],
          }),
        }) as never
    );
    trackSpy(spyOn(db, "insert")).mockImplementation(
      () =>
        ({
          values: () => Promise.resolve(),
        }) as never
    );
    trackSpy(
      spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({ success: true } as never)
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/resume`, {
      method: "POST",
    });

    const res = await resumePost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe("executing");
  });
});
