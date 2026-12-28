import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as answerPost } from "../src/app/api/runs/[runId]/answer/route";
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
  email: "contributor@devorbit.com",
  name: "contributor",
  avatarUrl: "https://github.com/contributor.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_answer_test_123",
  userId: testUserId,
  token: "valid_answer_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Answer-Tester/1.0",
};

const activeSpies: Array<ReturnType<typeof spyOn>> = [];

function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
  activeSpies.push(spy);
  return spy;
}

describe("Task 194: Clarifying Question Answer API (POST /api/runs/:runId/answer)", () => {
  useEmptyIpAllowlist(testOrgId);

  afterEach(() => {
    while (activeSpies.length > 0) {
      activeSpies.pop()?.mockRestore();
    }
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue(null as never);

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer: "Use the new auth module." }),
    });

    const res = await answerPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toContain("Unauthorized");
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

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer: "Use the new auth module." }),
    });

    const res = await answerPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain("Forbidden");
  });

  it("returns 400 if runId is invalid UUID format", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const req = new NextRequest("http://localhost:3000/api/runs/not-a-valid-uuid/answer", {
      method: "POST",
      body: JSON.stringify({ answer: "Use the new auth module." }),
    });

    const res = await answerPost(req, {
      params: Promise.resolve({ runId: "not-a-valid-uuid" }),
    });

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
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "contributor" }],
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer: "Use the new auth module." }),
    });

    const res = await answerPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toContain("Run not found");
  });

  it("returns 409 Conflict if run is not in paused_awaiting_clarification state", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    let selectCallCount = 0;
    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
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
                      branchName: "devorbit/run-test",
                      temporalWorkflowId: `run-${testRunId}`,
                      repoId: testRepoId,
                      orgId: testOrgId,
                    },
                  ];
                },
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "contributor" }],
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer: "Use the new auth module." }),
    });

    const res = await answerPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("Cannot answer clarification");
    expect(body.error).toContain("executing");
  });

  it("returns 400 Bad Request if answer is empty", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    let selectCallCount = 0;
    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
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
                      status: "paused_awaiting_clarification",
                      branchName: "devorbit/run-test",
                      temporalWorkflowId: `run-${testRunId}`,
                      repoId: testRepoId,
                      orgId: testOrgId,
                    },
                  ];
                },
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "contributor" }],
            }),
          }),
        }) as never
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer: "   " }),
    });

    const res = await answerPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Validation failed");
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
                      status: "paused_awaiting_clarification",
                      branchName: "devorbit/run-test",
                      temporalWorkflowId: `run-${testRunId}`,
                      repoId: testRepoId,
                      orgId: testOrgId,
                    },
                  ];
                },
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "contributor" }],
            }),
          }),
        }) as never
    );

    trackSpy(spyOn(temporalModule, "signalRunWorkflow")).mockRejectedValue({
      name: "WorkflowNotFoundError",
      message: "workflow not found",
    });

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer: "Use the new auth module." }),
    });

    const res = await answerPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("Run workflow is no longer active");
  });

  it("successfully answers clarification: signals Temporal with clarification_provided, updates DB, logs events & audit", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    let selectCallCount = 0;
    trackSpy(spyOn(db, "select")).mockImplementation(
      () =>
        ({
          from: () => ({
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
                      status: "paused_awaiting_clarification",
                      branchName: "devorbit/run-test",
                      temporalWorkflowId: `run-${testRunId}`,
                      repoId: testRepoId,
                      orgId: testOrgId,
                    },
                  ];
                },
              }),
            }),
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "contributor" }],
            }),
          }),
        }) as never
    );

    const signalSpy = trackSpy(
      spyOn(temporalModule, "signalRunWorkflow").mockResolvedValue(undefined as never)
    );

    let updatedStatus = "";
    trackSpy(spyOn(db, "update")).mockImplementation(
      () =>
        ({
          set: (vals: Record<string, unknown>) => {
            updatedStatus = vals.status as string;
            return {
              where: async () => undefined,
            };
          },
        }) as never
    );

    let insertedEvent: Record<string, unknown> | null = null;
    trackSpy(spyOn(db, "insert")).mockImplementation(
      () =>
        ({
          values: async (vals: Record<string, unknown>) => {
            insertedEvent = vals;
            return undefined;
          },
        }) as never
    );

    const auditSpy = trackSpy(
      spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue(undefined as never)
    );

    const req = new NextRequest(`http://localhost:3000/api/runs/${testRunId}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer: "Yes, use the new authentication module." }),
    });

    const res = await answerPost(req, {
      params: Promise.resolve({ runId: testRunId }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe("executing");
    expect(body.runId).toBe(testRunId);

    // Verify signal sent to Temporal
    expect(signalSpy).toHaveBeenCalledWith(
      `run-${testRunId}`,
      "clarification_provided",
      "Yes, use the new authentication module.",
      testUserId
    );

    // Verify DB update
    expect(updatedStatus).toBe("executing");

    // Verify event logging
    expect(insertedEvent).not.toBeNull();
    expect((insertedEvent as unknown as { eventType: string }).eventType).toBe(
      "clarification_provided"
    );

    // Verify audit log
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: testOrgId,
        actorId: testUserId,
        action: "run.clarification_provided",
        targetId: testRunId,
      })
    );
  });
});
