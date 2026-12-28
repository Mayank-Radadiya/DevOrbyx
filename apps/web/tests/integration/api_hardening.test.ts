import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { POST as webhookPost } from "../../src/app/api/github/webhooks/route";
import { POST as planPost } from "../../src/app/api/orgs/[orgId]/repos/[repoId]/issues/[issueId]/plan/route";
import { POST as takeoverPost } from "../../src/app/api/runs/[runId]/takeover/route";
import { useEmptyIpAllowlist } from "../setup/ip-allowlist";
import { auth } from "../../src/lib/auth";
import { db } from "../../src/db";
import * as temporalModule from "../../src/lib/temporal";
import * as webhookRouterModule from "../../src/lib/webhook-router";
import * as notificationsModule from "../../src/lib/notifications";
import * as auditLoggerModule from "../../src/lib/audit-logger";
import { mockRedisForRouteTests } from "../setup/redis-mock";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const TEST_SECRET = "phase1b-integration-webhook-secret-123456789";
const originalSecret = process.env.GITHUB_APP_WEBHOOK_SECRET;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b2222222-2222-2222-2222-222222222222";
const testRepoId = "c3333333-3333-3333-3333-333333333333";
const testIssueId = "e5555555-5555-5555-5555-555555555555";
const testRunId = "d4444444-4444-4444-4444-444444444444";

const mockAuthUser = {
  id: testUserId,
  email: "phase1b@devorbit.com",
  name: "phase1b",
  avatarUrl: "https://github.com/phase1b.png",
  githubId: "99999999",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_phase1b_123",
  userId: testUserId,
  token: "phase1b_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Phase1b-Tester/1.0",
};

const activeSpies: Array<ReturnType<typeof spyOn>> = [];
function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
  activeSpies.push(spy);
  return spy;
}

function sign(body: string): string {
  const hmac = crypto.createHmac("sha256", TEST_SECRET);
  hmac.update(body, "utf-8");
  return `sha256=${hmac.digest("hex")}`;
}

function webhookReq(body: string, event: string, delivery?: string): NextRequest {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-hub-signature-256": sign(body),
    "x-github-event": event,
  };
  if (delivery !== undefined) headers["x-github-delivery"] = delivery;
  return new NextRequest("http://localhost:3000/api/github/webhooks", {
    method: "POST",
    headers,
    body,
  });
}

mockRedisForRouteTests();

beforeEach(() => {
  process.env.GITHUB_APP_WEBHOOK_SECRET = TEST_SECRET;
});

afterEach(() => {
  if (originalSecret === undefined) delete process.env.GITHUB_APP_WEBHOOK_SECRET;
  else process.env.GITHUB_APP_WEBHOOK_SECRET = originalSecret;
  while (activeSpies.length > 0) {
    activeSpies.pop()?.mockRestore();
  }
});

describe("Phase 1b hardening: config pipeline via webhook dedup", () => {
  it("processes a .devorbit.yml push webhook exactly once (enqueued, then duplicate)", async () => {
    const processSpy = trackSpy(
      spyOn(webhookRouterModule, "processWebhookAsync").mockResolvedValue(undefined)
    );
    const payload = JSON.stringify({
      ref: "refs/heads/main",
      repository: { full_name: "acme/api", id: 4242 },
      commits: [{ modified: [".devorbit.yml"], id: "abc123" }],
    });
    const deliveryId = `phase1b-delivery-${Date.now()}`;

    const first = await webhookPost(webhookReq(payload, "push", deliveryId));
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ received: true, status: "enqueued" });

    const second = await webhookPost(webhookReq(payload, "push", deliveryId));
    expect(second.status).toBe(200);
    const secondBody = await second.json();
    expect(secondBody.status).toBe("duplicate");
    expect(secondBody.deliveryId).toBe(deliveryId);

    expect(processSpy).toHaveBeenCalledTimes(1);
    expect(processSpy).toHaveBeenCalledWith(
      "push",
      expect.objectContaining({ ref: "refs/heads/main" }),
      deliveryId
    );
  });

  it("falls back to deterministic body-hash dedup when delivery header is missing", async () => {
    const processSpy = trackSpy(
      spyOn(webhookRouterModule, "processWebhookAsync").mockResolvedValue(undefined)
    );
    const payload = JSON.stringify({
      ref: "refs/heads/main",
      repository: { full_name: "acme/api", id: 4242 },
      commits: [{ modified: [".devorbit.yml"], id: "def456" }],
    });

    const first = await webhookPost(webhookReq(payload, "push"));
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ status: "enqueued" });

    const second = await webhookPost(webhookReq(payload, "push"));
    expect(second.status).toBe(200);
    const body = await second.json();
    expect(body.status).toBe("duplicate");
    expect(String(body.deliveryId)).toStartWith("body_sha256_");
    expect(processSpy).toHaveBeenCalledTimes(1);
  });
});

describe("Phase 1b hardening: plan concurrency + rate limiting", () => {
  const planUrl = `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/issues/${testIssueId}/plan`;
  const planParams = {
    params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, issueId: testIssueId }),
  };

  // Routes db.select by projected fields:
  // - {role} -> membership check, {repoId} -> repo/issue join, else active-run pre-flight queue.
  function mockPlanDb(activeRunQueue: unknown[][]) {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    trackSpy(spyOn(db, "select")).mockImplementation(((fields?: any) => {
      if (fields && fields.role) {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "contributor" }],
            }),
          }),
        };
      }
      if (fields && fields.repoId) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [{ repoId: testRepoId, issueTitle: "Bug", issueBody: "Body" }],
              }),
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => ({
            orderBy: () => ({ limit: async () => activeRunQueue.shift() ?? [] }),
          }),
        }),
      };
    }) as never);
    trackSpy(spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({} as never));
  }

  it("happy path: rate limiting allows the request, exactly one Temporal run starts (201)", async () => {
    mockPlanDb([[]]);
    const runId = "11111111-1111-4111-8111-111111111111";
    trackSpy(spyOn(db, "insert")).mockImplementation(
      (() =>
        ({
          values: () => ({ returning: async () => [{ id: runId }] }),
        }) as never) as never
    );
    const started: string[] = [];
    trackSpy(spyOn(temporalModule, "startRunWorkflow")).mockImplementation((async (opts: {
      runId: string;
      workflowId?: string;
    }) => {
      started.push(opts.workflowId ?? `run-${opts.runId}`);
      return { workflowId: opts.workflowId ?? `run-${opts.runId}` };
    }) as never);
    trackSpy(spyOn(db, "update")).mockImplementation(
      (() => ({ set: () => ({ where: async () => [{ id: runId }] }) }) as never) as never
    );

    const res = await planPost(
      new NextRequest(planUrl, { method: "POST", body: "{}" }),
      planParams
    );

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ success: true, runId });
    expect(started).toEqual([`run-issue-${testIssueId}`]);
  });

  it("duplicate plan for same issue: pre-flight rejects with 409, no second Temporal run", async () => {
    const existingRunId = "aaaaaaaa-1111-4111-8111-111111111111";
    mockPlanDb([[{ id: existingRunId, status: "executing" }]]);
    const startSpy = trackSpy(
      spyOn(temporalModule, "startRunWorkflow").mockResolvedValue({} as never)
    );
    const insertSpy = trackSpy(spyOn(db, "insert"));

    const res = await planPost(
      new NextRequest(planUrl, { method: "POST", body: "{}" }),
      planParams
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ runId: existingRunId, status: "executing" });
    expect(startSpy).not.toHaveBeenCalled();
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("race path: Temporal REJECT_DUPLICATE wins, orphan run cleaned, 409 returned", async () => {
    const runA = { id: "aaaaaaaa-1111-4111-8111-111111111111", status: "queued" };
    const runBId = "bbbbbbbb-2222-4222-8222-222222222222";
    mockPlanDb([[], [runA]]);
    trackSpy(spyOn(db, "insert")).mockImplementation(
      (() =>
        ({
          values: () => ({ returning: async () => [{ id: runBId }] }),
        }) as never) as never
    );
    const alreadyStarted = new Error("WorkflowExecutionAlreadyStartedError: already started");
    alreadyStarted.name = "WorkflowExecutionAlreadyStartedError";
    trackSpy(spyOn(temporalModule, "startRunWorkflow")).mockRejectedValue(alreadyStarted);
    const deletedIds: string[] = [];
    trackSpy(spyOn(db, "delete")).mockImplementation(
      (() =>
        ({
          where: () => {
            deletedIds.push(runBId);
            return Promise.resolve([{ id: runBId }]);
          },
        }) as never) as never as never
    );

    const res = await planPost(
      new NextRequest(planUrl, { method: "POST", body: "{}" }),
      planParams
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ runId: runA.id });
    expect(deletedIds).toEqual([runBId]);
  });
});

describe("Phase 1b hardening: takeover preservation E2E", () => {
  useEmptyIpAllowlist(testOrgId);

  let originalInternalSecret: string | undefined;

  beforeEach(() => {
    originalInternalSecret = process.env.INTERNAL_API_SECRET;
    process.env.INTERNAL_API_SECRET = "phase1b-takeover-test-only";
  });

  afterEach(() => {
    if (originalInternalSecret === undefined) delete process.env.INTERNAL_API_SECRET;
    else process.env.INTERNAL_API_SECRET = originalInternalSecret;
  });

  it("takeover on test_failed run: sandbox torn down, branch preserved, diff-link notification sent", async () => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    const branchName = "devorbit/run-d4444444";
    const runRow = {
      id: testRunId,
      status: "test_failed",
      branchName,
      temporalWorkflowId: `run-${testRunId}`,
      repoId: testRepoId,
      orgId: testOrgId,
      fullName: "acme/api",
      defaultBranch: "main",
    };
    trackSpy(spyOn(db, "select")).mockImplementation(
      (() =>
        ({
          from: () => ({
            innerJoin: () => ({ where: () => ({ limit: async () => [runRow] }) }),
            where: () => ({ limit: async () => [{ orgId: testOrgId, role: "maintainer" }] }),
          }),
        }) as never) as never
    );
    const signalSpy = trackSpy(
      spyOn(temporalModule, "signalRunWorkflow").mockResolvedValue(undefined)
    );
    const fetchSpy = trackSpy(
      spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }))
    );
    let updatedStatus = "";
    trackSpy(spyOn(db, "update")).mockImplementation(
      (() =>
        ({
          set: (values: any) => {
            updatedStatus = values.status;
            return { where: async () => [{ id: testRunId }] };
          },
        }) as never) as never
    );
    let insertedEvent: any = null;
    trackSpy(spyOn(db, "insert")).mockImplementation(
      (() =>
        ({
          values: async (vals: any) => {
            insertedEvent = vals;
            return [{ id: "event-123" }];
          },
        }) as never) as never
    );
    const auditSpy = trackSpy(
      spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({} as never)
    );
    const actionUrl = "https://github.com/acme/api/compare/main...devorbit/run-d4444444";
    const notifySpy = trackSpy(
      spyOn(notificationsModule, "notifyTakeover").mockResolvedValue({
        count: 1,
        notifiedUsers: [testUserId],
        summary: "Takeover summary with diff",
        actionUrl,
      } as never)
    );

    const res = await takeoverPost(
      new NextRequest(`http://localhost:3000/api/runs/${testRunId}/takeover`, { method: "POST" }),
      { params: Promise.resolve({ runId: testRunId }) }
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ success: true, status: "human_takeover", branchName });
    // Branch preserved + diff link dispatched (no branch deletion).
    expect(body.actionUrl).toBe(actionUrl);
    expect(body.notifiedCount).toBe(1);

    expect(signalSpy).toHaveBeenCalledWith(testRunId, "human_takeover", testUserId);
    // Sandbox teardown attempted via internal agent endpoint.
    const teardownCalls = fetchSpy.mock.calls.filter((c) =>
      String(c[0]).includes(`/api/internal/runs/${testRunId}/teardown`)
    );
    expect(teardownCalls.length).toBe(1);
    // No GitHub branch deletion call escapes.
    const githubCalls = fetchSpy.mock.calls.filter((c) => String(c[0]).includes("api.github.com"));
    expect(githubCalls.length).toBe(0);

    expect(updatedStatus).toBe("human_takeover");
    expect(insertedEvent?.eventType).toBe("human_takeover_initiated");
    expect(insertedEvent?.actorId).toBe(testUserId);
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: testOrgId,
        action: "run.human_takeover",
        targetId: testRunId,
      })
    );
    expect(notifySpy).toHaveBeenCalledWith(
      expect.objectContaining({ runId: testRunId, branchName, repoFullName: "acme/api" })
    );
  });
});
