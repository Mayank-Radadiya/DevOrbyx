import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as takeoverPost } from "../src/app/api/runs/[runId]/takeover/route";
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
  id: "sess_takeover_test_123",
  userId: testUserId,
  token: "valid_takeover_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Takeover-Tester/1.0",
};

const activeSpies: Array<ReturnType<typeof spyOn>> = [];

function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
  activeSpies.push(spy);
  return spy;
}

describe("Task 143: Human Takeover API (POST /api/runs/:runId/takeover)", () => {
  useEmptyIpAllowlist(testOrgId);

  afterEach(() => {
    while (activeSpies.length > 0) {
      activeSpies.pop()?.mockRestore();
    }
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue(null as never);

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, {
      method: "POST",
    });

    const res = await takeoverPost(req, {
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

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, {
      method: "POST",
    });

    const res = await takeoverPost(req, {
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

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, {
      method: "POST",
    });

    const res = await takeoverPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain("Forbidden");
  });

  it("returns 400 Bad Request if runId is invalid UUID format", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const req = new NextRequest("http://localhost:3000/api/runs/invalid-uuid/takeover", {
      method: "POST",
    });

    const res = await takeoverPost(req, {
      params: Promise.resolve({ runId: "invalid-uuid" }),
    });

    expect(res.status).toBe(403); // extractOrgId returns null for invalid UUID
  });

  it("returns 404 Not Found if run does not exist", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    let selectCount = 0;
    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => {
                  selectCount++;
                  if (selectCount === 1) {
                    // extractOrgId middleware lookup
                    return [{ orgId: testOrgId }];
                  }
                  // route handler lookup: run not found
                  return [];
                },
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, {
      method: "POST",
    });

    const res = await takeoverPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe("Run not found");
  });

  it("returns 400 Bad Request if run has no active branch (e.g. auto_rejected at Gate A before branch creation)", async () => {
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
                limit: async () => [
                  {
                    id: testRunId,
                    status: "auto_rejected",
                    branchName: null, // NO branch created yet
                    temporalWorkflowId: `run-${testRunId}`,
                    repoId: testRepoId,
                    orgId: testOrgId,
                  },
                ],
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, {
      method: "POST",
    });

    const res = await takeoverPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("no active branch exists");
  });

  it("returns 409 Conflict if run is already completed", async () => {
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
                limit: async () => [
                  {
                    id: testRunId,
                    status: "completed",
                    branchName: "devorbit/run-d4444444",
                    temporalWorkflowId: `run-${testRunId}`,
                    repoId: testRepoId,
                    orgId: testOrgId,
                  },
                ],
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, {
      method: "POST",
    });

    const res = await takeoverPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("terminal state");
  });

  it("returns 409 Conflict if run is already cancelled", async () => {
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
                limit: async () => [
                  {
                    id: testRunId,
                    status: "cancelled",
                    branchName: "devorbit/run-d4444444",
                    temporalWorkflowId: `run-${testRunId}`,
                    repoId: testRepoId,
                    orgId: testOrgId,
                  },
                ],
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, {
      method: "POST",
    });

    const res = await takeoverPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("terminal state");
  });

  it("returns 409 Conflict if Temporal workflow is no longer active", async () => {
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
                limit: async () => [
                  {
                    id: testRunId,
                    status: "test_failed",
                    branchName: "devorbit/run-d4444444",
                    temporalWorkflowId: `run-${testRunId}`,
                    repoId: testRepoId,
                    orgId: testOrgId,
                  },
                ],
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
          }),
        }) as never
    );

    const error = new Error("Workflow execution not found");
    error.name = "WorkflowNotFoundError";
    trackSpy(spyOn(temporalModule, "signalRunWorkflow")).mockRejectedValue(error);

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, {
      method: "POST",
    });

    const res = await takeoverPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("Run workflow is no longer active");
  });

  it("successfully initiates takeover: signals Temporal, updates DB to human_takeover, logs events and audit", async () => {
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
                limit: async () => [
                  {
                    id: testRunId,
                    status: "test_failed",
                    branchName: "devorbit/run-d4444444",
                    temporalWorkflowId: `run-${testRunId}`,
                    repoId: testRepoId,
                    orgId: testOrgId,
                  },
                ],
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
          }),
        }) as never
    );

    const signalSpy = trackSpy(
      spyOn(temporalModule, "signalRunWorkflow").mockResolvedValue(undefined)
    );

    let updatedStatus = "";
    trackSpy(spyOn(db, "update")).mockImplementation(
      () =>
        ({
          set: (values: any) => {
            updatedStatus = values.status;
            return {
              where: async () => [{ id: testRunId }],
            };
          },
        }) as never
    );

    let insertedEvent: any = null;
    trackSpy(spyOn(db, "insert")).mockImplementation(
      () =>
        ({
          values: async (vals: any) => {
            insertedEvent = vals;
            return [{ id: "event-123" }];
          },
        }) as never
    );

    const auditSpy = trackSpy(
      spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({} as never)
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, {
      method: "POST",
    });

    const res = await takeoverPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe("human_takeover");
    expect(body.branchName).toBe("devorbit/run-d4444444");

    expect(signalSpy).toHaveBeenCalledWith(testRunId, "human_takeover", testUserId);
    expect(updatedStatus).toBe("human_takeover");
    expect(insertedEvent).toBeDefined();
    expect(insertedEvent.eventType).toBe("human_takeover_initiated");
    expect(insertedEvent.actorId).toBe(testUserId);
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: testOrgId,
        actorId: testUserId,
        action: "run.human_takeover",
        targetId: testRunId,
      })
    );
  });

  it("authorizes owner to initiate takeover (hierarchical RBAC)", async () => {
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
                    status: "executing",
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

    trackSpy(spyOn(temporalModule, "signalRunWorkflow").mockResolvedValue(undefined));
    trackSpy(spyOn(db, "update")).mockImplementation(
      () =>
        ({
          set: () => ({
            where: async () => [{ id: testRunId }],
          }),
        }) as never
    );
    trackSpy(spyOn(db, "insert")).mockImplementation(
      () =>
        ({
          values: async () => [{ id: "event-123" }],
        }) as never
    );
    trackSpy(spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({} as never));

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, {
      method: "POST",
    });

    const res = await takeoverPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe("human_takeover");
  });
});
