import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as takeoverPost } from "../src/app/api/runs/[runId]/takeover/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import { generateTakeoverSummary, notifyTakeover } from "../src/lib/notifications";
import * as temporalModule from "../src/lib/temporal";
import * as auditLoggerModule from "../src/lib/audit-logger";
import { useEmptyIpAllowlist } from "./setup/ip-allowlist";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const maintainer2Id = "a2222222-2222-2222-2222-222222222222";
const ownerId = "a3333333-3333-3333-3333-333333333333";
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

function createMockQueryBuilder(result: any) {
  const promise = Promise.resolve(result);
  const qb: any = {
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
    from: () => qb,
    where: () => qb,
    innerJoin: () => qb,
    leftJoin: () => qb,
    limit: () => qb,
    orderBy: () => qb,
    groupBy: () => qb,
    set: () => qb,
    values: () => qb,
    returning: () => qb,
  };
  return qb;
}

describe("Task 145: Takeover Notification & Summary Unit Tests", () => {
  afterEach(() => {
    while (activeSpies.length > 0) {
      activeSpies.pop()?.mockRestore();
    }
  });

  describe("generateTakeoverSummary", () => {
    it("returns 'No code changes were made prior to handoff' for empty events", () => {
      const summary = generateTakeoverSummary([]);
      expect(summary).toBe("No code changes were made prior to handoff");
    });

    it("returns 'No code changes were made prior to handoff' when only plan generation events exist", () => {
      const summary = generateTakeoverSummary([
        { eventType: "plan_generating", summaryText: "Generating plan" },
        { eventType: "plan_generated", summaryText: "Plan created" },
        { eventType: "status_changed", summaryText: "Status changed to awaiting_approval" },
      ]);
      expect(summary).toBe("No code changes were made prior to handoff");
    });

    it("summarizes progress with Gate B pass and test failure", () => {
      const summary = generateTakeoverSummary([
        {
          eventType: "agent_step",
          summaryText: 'write_to_file {"TargetFile": "/workspace/src/auth.ts"}',
        },
        {
          eventType: "agent_step",
          summaryText: 'modify_file {"TargetFile": "/workspace/src/session.ts"}',
        },
        {
          eventType: "agent_step",
          summaryText: 'write_to_file {"TargetFile": "/workspace/tests/auth.test.ts"}',
        },
        {
          eventType: "gate_b_passed",
          summaryText: "Actual diff passed No-Go Zones + Blast Radius checks",
        },
        {
          eventType: "test_failed",
          summaryText: "Test suite failed (1 failed, 12 passed)",
        },
      ]);
      expect(summary).toBe(
        "Agent modified 3 files and successfully passed Gate B, but failed testing"
      );
    });

    it("summarizes progress with Gate B pass and test pass", () => {
      const summary = generateTakeoverSummary([
        {
          eventType: "agent_step",
          summaryText: 'write_to_file {"TargetFile": "src/utils.ts"}',
        },
        {
          eventType: "gate_b_passed",
          summaryText: "Gate B passed",
        },
        {
          eventType: "tests_passed",
          summaryText: "All 10 tests passed",
        },
      ]);
      expect(summary).toBe("Agent modified 1 file and successfully passed Gate B and testing");
    });

    it("summarizes progress with Gate B rejection", () => {
      const summary = generateTakeoverSummary([
        {
          eventType: "agent_step",
          summaryText: 'write_to_file {"TargetFile": "secrets.env"}',
        },
        {
          eventType: "gate_b_rejected",
          summaryText: "Gate B rejected: modified forbidden zone",
        },
      ]);
      expect(summary).toBe("Agent modified 1 file, but failed Gate B");
    });

    it("summarizes progress with budget pause", () => {
      const summary = generateTakeoverSummary([
        {
          eventType: "agent_step",
          summaryText: 'write_to_file {"TargetFile": "src/app.py"}',
        },
        {
          eventType: "budget_paused",
          summaryText: "Budget cap exceeded after 5 completed step(s)",
        },
      ]);
      expect(summary).toBe("Agent modified 1 file, but paused due to budget cap");
    });
  });

  describe("notifyTakeover", () => {
    it("notifies Maintainers and Owners of the organization with GitHub diff URL format", async () => {
      const insertedNotifications: any[] = [];

      trackSpy(
        spyOn(db, "select").mockImplementation(((fields?: any) => {
          // Duplicate check: selects { id: notifications.id }
          if (fields && fields.id && !fields.userId) {
            return createMockQueryBuilder([]);
          }
          // Members check: selects { userId: orgMemberships.userId }
          if (fields && fields.userId) {
            return createMockQueryBuilder([
              { userId: testUserId },
              { userId: maintainer2Id },
              { userId: ownerId },
            ]);
          }
          return createMockQueryBuilder([]);
        }) as never)
      );

      trackSpy(
        spyOn(db, "insert").mockImplementation(
          () =>
            ({
              values: async (vals: any) => {
                insertedNotifications.push(vals);
                return [{ id: "notif-123", ...vals }];
              },
            }) as never
        )
      );

      const result = await notifyTakeover({
        runId: testRunId,
        orgId: testOrgId,
        repoId: testRepoId,
        repoFullName: "acme-corp/backend-service",
        branchName: "devorbit/run-d4444444",
        defaultBranch: "main",
        actorId: testUserId,
        summary: "Agent modified 3 files and successfully passed Gate B, but failed testing",
      });

      expect(result.count).toBe(3);
      expect(result.notifiedUsers).toEqual([testUserId, maintainer2Id, ownerId]);
      expect(result.actionUrl).toBe(
        "https://github.com/acme-corp/backend-service/compare/main...devorbit/run-d4444444"
      );

      expect(insertedNotifications.length).toBe(3);
      for (const n of insertedNotifications) {
        expect(n.type).toBe("takeover");
        expect(n.title).toBe("Human Takeover Initiated");
        expect(n.message).toContain("devorbit/run-d4444444");
        expect(n.message).toContain(
          "Agent modified 3 files and successfully passed Gate B, but failed testing"
        );
        expect(n.actionUrl).toBe(
          "https://github.com/acme-corp/backend-service/compare/main...devorbit/run-d4444444"
        );
        expect(n.orgId).toBe(testOrgId);
        expect(n.relatedRunId).toBe(testRunId);
      }
    });

    it("handles empty commits gracefully with accurate diff URL", async () => {
      const insertedNotifications: any[] = [];

      trackSpy(
        spyOn(db, "select").mockImplementation(((fields?: any) => {
          if (fields && fields.id && !fields.userId) {
            return createMockQueryBuilder([]);
          }
          if (fields && fields.userId) {
            return createMockQueryBuilder([{ userId: testUserId }]);
          }
          return createMockQueryBuilder([]);
        }) as never)
      );

      trackSpy(
        spyOn(db, "insert").mockImplementation(
          () =>
            ({
              values: async (vals: any) => {
                insertedNotifications.push(vals);
                return [{ id: "notif-empty" }];
              },
            }) as never
        )
      );

      const result = await notifyTakeover({
        runId: testRunId,
        orgId: testOrgId,
        repoId: testRepoId,
        repoFullName: "facebook/react",
        branchName: "devorbit/run-empty123",
        defaultBranch: "main",
        actorId: testUserId,
        summary: "No code changes were made prior to handoff",
      });

      expect(result.count).toBe(1);
      expect(result.summary).toBe("No code changes were made prior to handoff");
      expect(result.actionUrl).toBe(
        "https://github.com/facebook/react/compare/main...devorbit/run-empty123"
      );
      expect(insertedNotifications[0].message).toContain(
        "No code changes were made prior to handoff"
      );
    });
  });

  describe("Integration: POST /api/runs/:runId/takeover dispatches takeover notification", () => {
    useEmptyIpAllowlist(testOrgId);

    it("generates notification records for maintainers with GitHub diff URL when takeover is called", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const insertedNotifications: any[] = [];

      trackSpy(
        spyOn(db, "select").mockImplementation(((fields?: any) => {
          // withRole RBAC check: role lookup from orgMemberships
          if (fields && fields.role) {
            return createMockQueryBuilder([{ orgId: testOrgId, role: "maintainer" }]);
          }
          // notifyTakeover members query
          if (fields && fields.userId && !fields.id) {
            return createMockQueryBuilder([{ userId: testUserId }, { userId: maintainer2Id }]);
          }
          // notifyTakeover duplicate check (only id field)
          if (fields && fields.id && !fields.branchName && !fields.fullName) {
            return createMockQueryBuilder([]);
          }
          // Run query lookup in route handler
          if (fields && (fields.branchName || fields.fullName || fields.temporalWorkflowId)) {
            return createMockQueryBuilder([
              {
                id: testRunId,
                status: "test_failed",
                branchName: "devorbit/run-d4444444",
                temporalWorkflowId: `run-${testRunId}`,
                repoId: testRepoId,
                orgId: testOrgId,
                fullName: "devorbit/core-engine",
                defaultBranch: "main",
              },
            ]);
          }
          // withRole org extraction fallback
          return createMockQueryBuilder([{ orgId: testOrgId }]);
        }) as never)
      );

      trackSpy(spyOn(temporalModule, "signalRunWorkflow").mockResolvedValue(undefined));
      trackSpy(spyOn(db, "update")).mockImplementation(
        () => createMockQueryBuilder([{ id: testRunId }]) as never
      );

      trackSpy(
        spyOn(db, "insert").mockImplementation(
          () =>
            ({
              values: async (vals: any) => {
                if (vals.type === "takeover") {
                  insertedNotifications.push(vals);
                }
                return [{ id: "res-123" }];
              },
            }) as never
        )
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
      expect(body.branchName).toBe("devorbit/run-d4444444");
      expect(body.actionUrl).toBe(
        "https://github.com/devorbit/core-engine/compare/main...devorbit/run-d4444444"
      );
      expect(body.notifiedCount).toBe(2);

      // Verify records inserted into notifications
      expect(insertedNotifications.length).toBe(2);
      expect(insertedNotifications[0].type).toBe("takeover");
      expect(insertedNotifications[0].title).toBe("Human Takeover Initiated");
      expect(insertedNotifications[0].actionUrl).toBe(
        "https://github.com/devorbit/core-engine/compare/main...devorbit/run-d4444444"
      );
    });
  });
});
