import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as resolveConflictPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/resolve-conflict/route";
import { POST as cancelPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/cancel/route";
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
  id: "sess_resolve_conflict_test_123",
  userId: testUserId,
  token: "valid_resolve_conflict_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "ResolveConflict-Tester/1.0",
};

const activeSpies: Array<ReturnType<typeof spyOn>> = [];

function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
  activeSpies.push(spy);
  return spy;
}

function mockRunRow(status: string) {
  trackSpy(spyOn(db, "select")).mockReturnValue({
    from: () => ({
      innerJoin: () => ({
        where: () => ({
          limit: async () => [{ id: testRunId, status }],
        }),
      }),
    }),
  } as never);
}

function routeParams() {
  return {
    params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
  };
}

describe("Task 184: resolve-conflict endpoint + cancel stays valid", () => {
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

  it("POST resolve-conflict on a paused_conflict_handoff run -> success, status back to executing, audit logged", async () => {
    mockRunRow("paused_conflict_handoff");

    const signalSpy = trackSpy(
      spyOn(temporalModule, "signalRunWorkflow").mockResolvedValue(undefined)
    );

    let updatedStatus: string | undefined;
    trackSpy(spyOn(db, "update")).mockReturnValue({
      set: (vals: Record<string, unknown>) => {
        updatedStatus = vals.status as string;
        return { where: async () => [] };
      },
    } as never);

    let loggedAudit: Record<string, unknown> | undefined;
    trackSpy(
      spyOn(auditLoggerModule, "logAuditAction").mockImplementation(async (entry) => {
        loggedAudit = entry as unknown as Record<string, unknown>;
        return { success: true };
      })
    );

    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/resolve-conflict`,
      { method: "POST" }
    );

    const res = await resolveConflictPost(req, routeParams());

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(updatedStatus).toBe("executing");
    expect(signalSpy).toHaveBeenCalledTimes(1);
    expect(signalSpy).toHaveBeenCalledWith(testRunId, "resolve_conflict", testUserId);
    expect(loggedAudit).toBeDefined();
    expect(loggedAudit?.action).toBe("run.conflict_resolved");
    expect(loggedAudit?.targetId).toBe(testRunId);
    expect(loggedAudit?.metadata).toEqual({ resolvedBy: testUserId });
  });

  it("POST resolve-conflict on an executing run -> 409", async () => {
    mockRunRow("executing");

    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/resolve-conflict`,
      { method: "POST" }
    );

    const res = await resolveConflictPost(req, routeParams());

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toContain("not conflict-paused");
  });

  it("POST cancel on a paused_conflict_handoff run -> success (not 409 terminal)", async () => {
    mockRunRow("paused_conflict_handoff");

    trackSpy(spyOn(temporalModule, "cancelRunWorkflow").mockResolvedValue(undefined));

    let updatedStatus: string | undefined;
    trackSpy(spyOn(db, "update")).mockReturnValue({
      set: (vals: Record<string, unknown>) => {
        updatedStatus = vals.status as string;
        return { where: async () => [] };
      },
    } as never);

    trackSpy(
      spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({ success: true } as never)
    );

    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/cancel`,
      { method: "POST" }
    );

    const res = await cancelPost(req, routeParams());

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(updatedStatus).toBe("cancelled");
  });
});
