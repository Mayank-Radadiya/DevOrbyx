import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as eventsGet } from "../src/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/events/route";
import { POST as rerunPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/rerun/route";
import { TERMINAL_RUN_STATUSES } from "../src/lib/hooks/use-run-events";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import * as rbacModule from "../src/lib/rbac";
import * as temporalModule from "../src/lib/temporal";
import * as auditLoggerModule from "../src/lib/audit-logger";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b2222222-2222-2222-2222-222222222222";
const testRepoId = "c3333333-3333-3333-3333-333333333333";
const testRunId = "d4444444-4444-4444-4444-444444444444";
const testIssueId = "e5555555-5555-5555-5555-555555555555";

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
  id: "sess_obs_test_123",
  userId: testUserId,
  token: "valid_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Observability-Tester/1.0",
};

const activeSpies: Array<ReturnType<typeof spyOn>> = [];

function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
  activeSpies.push(spy);
  return spy;
}

describe("Batch 1: Observability Core Test Suite (Tasks 104, 105, 106, 108, 109)", () => {
  beforeEach(() => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    } as never);

    trackSpy(spyOn(rbacModule, "getUserOrgRole")).mockResolvedValue("maintainer");
    trackSpy(spyOn(rbacModule, "hasRequiredRole")).mockReturnValue(true);
  });

  afterEach(() => {
    while (activeSpies.length > 0) {
      activeSpies.pop()?.mockRestore();
    }
  });

  describe("Task 104: SSE Hook & Status Definitions", () => {
    it("includes human_takeover and other terminal states in TERMINAL_RUN_STATUSES", () => {
      expect(TERMINAL_RUN_STATUSES.has("completed")).toBe(true);
      expect(TERMINAL_RUN_STATUSES.has("cancelled")).toBe(true);
      expect(TERMINAL_RUN_STATUSES.has("auto_rejected")).toBe(true);
      expect(TERMINAL_RUN_STATUSES.has("rejected")).toBe(true);
      expect(TERMINAL_RUN_STATUSES.has("test_failed")).toBe(true);
      expect(TERMINAL_RUN_STATUSES.has("human_takeover")).toBe(true);
      expect(TERMINAL_RUN_STATUSES.has("executing")).toBe(false);
      expect(TERMINAL_RUN_STATUSES.has("plan_generating")).toBe(false);
    });
  });

  describe("Task 106: Run Replay from Event Log API (GET .../runs/[runId]/events)", () => {
    it("returns 401 Unauthorized when unauthenticated", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue(null as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/events`,
        { method: "GET" }
      );

      const res = await eventsGet(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 400 Bad Request when UUIDs are invalid", async () => {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/invalid-repo/runs/invalid-run/events`,
        { method: "GET" }
      );

      const res = await eventsGet(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: "invalid-repo", runId: "invalid-run" }),
      });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("Invalid ID format");
    });

    it("returns 404 when run does not exist or does not belong to the repo/org", async () => {
      trackSpy(spyOn(db, "select")).mockReturnValue({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }),
      } as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/events`,
        { method: "GET" }
      );

      const res = await eventsGet(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
      });
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body.error).toBe("Run not found");
    });

    it("returns 200 with chronological events matching SSE payload shape", async () => {
      const mockEventDate = new Date("2026-08-27T10:00:00Z");
      let selectCalls = 0;
      trackSpy(spyOn(db, "select")).mockImplementation(() => {
        selectCalls++;
        if (selectCalls === 1) {
          // run owned
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [{ id: testRunId }],
                }),
              }),
            }),
          } as never;
        }
        // events select
        return {
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: async () => [
                  {
                    id: "ev111111-1111-1111-1111-111111111111",
                    runId: testRunId,
                    orgId: testOrgId,
                    repoId: testRepoId,
                    timestamp: mockEventDate,
                    eventType: "agent_step",
                    summaryText: "Planning phase complete",
                    actorId: testUserId,
                    costDelta: "0.005000",
                  },
                ],
              }),
            }),
          }),
        } as never;
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/events`,
        { method: "GET" }
      );

      const res = await eventsGet(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.events).toHaveLength(1);
      expect(body.events[0].id).toBe("ev111111-1111-1111-1111-111111111111");
      expect(body.events[0].event_type).toBe("agent_step");
      expect(body.events[0].cost_delta).toBe(0.005);
      expect(body.events[0].timestamp).toBe(mockEventDate.toISOString());
    });
  });

  describe("Task 109: Re-run from Snapshot API (POST .../runs/[runId]/rerun)", () => {
    it("returns 400 when route identifiers are invalid", async () => {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/bad-id/runs/${testRunId}/rerun`,
        {
          method: "POST",
          body: JSON.stringify({}),
        }
      );

      const res = await rerunPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: "bad-id", runId: testRunId }),
      });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("Invalid identifiers");
    });

    it("returns 404 when source run does not exist", async () => {
      trackSpy(spyOn(db, "select")).mockReturnValue({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }),
      } as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/rerun`,
        {
          method: "POST",
          body: JSON.stringify({}),
        }
      );

      const res = await rerunPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
      });
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body.error).toBe("Run not found");
    });

    it("returns 409 when source run has no linked issue", async () => {
      trackSpy(spyOn(db, "select")).mockReturnValue({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [{ id: testRunId, issueId: null }],
            }),
          }),
        }),
      } as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/rerun`,
        {
          method: "POST",
          body: JSON.stringify({}),
        }
      );

      const res = await rerunPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
      });
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error).toBe("Source run has no linked issue to rerun from");
    });

    it("successfully creates a rerun, triggers workflow, logs audit action, and returns 201", async () => {
      const newRunId = "f6666666-6666-6666-6666-666666666666";

      let selectCalls = 0;
      trackSpy(spyOn(db, "select")).mockImplementation(() => {
        selectCalls++;
        if (selectCalls === 1) {
          // source run
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [{ id: testRunId, issueId: testIssueId }],
                }),
              }),
            }),
          } as never;
        }
        // issue
        return {
          from: () => ({
            where: () => ({
              limit: async () => [
                { id: testIssueId, title: "Fix auth race condition", body: "Issue description" },
              ],
            }),
          }),
        } as never;
      });

      trackSpy(spyOn(db, "insert")).mockReturnValue({
        values: () => ({
          returning: async () => [{ id: newRunId }],
        }),
      } as never);

      trackSpy(spyOn(db, "update")).mockReturnValue({
        set: () => ({
          where: async () => undefined,
        }),
      } as never);

      const startWorkflowSpy = trackSpy(
        spyOn(temporalModule, "startRunWorkflow").mockResolvedValue({
          workflowId: `run-${newRunId}`,
        } as never)
      );

      const auditSpy = trackSpy(
        spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue(undefined as never)
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/rerun`,
        {
          method: "POST",
          body: JSON.stringify({ modelName: "claude-3-5-sonnet-20241022" }),
        }
      );

      const res = await rerunPost(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.runId).toBe(newRunId);

      expect(startWorkflowSpy).toHaveBeenCalledTimes(1);
      expect(auditSpy).toHaveBeenCalledTimes(1);
    });
  });
});
