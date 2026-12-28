import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";

// Provide fake keys so the lazy Stripe singleton can initialize in unit tests
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_stripe_webhook_tests";
process.env.STRIPE_WEBHOOK_SECRET =
  process.env.STRIPE_WEBHOOK_SECRET || "whsec_stripe_webhook_tests";

import { GET as listAuditLogsGet } from "../src/app/api/orgs/[orgId]/audit-logs/route";
import { PATCH as updateMemberRolePatch } from "../src/app/api/orgs/[orgId]/members/[userId]/route";
import { POST as activateRepoPost } from "../src/app/api/orgs/[orgId]/repos/route";
import { POST as createGuardrailPost } from "../src/app/api/orgs/[orgId]/guardrails/route";
import { POST as stripeWebhookPost } from "../src/app/api/webhooks/stripe/route";
import { auth } from "../src/lib/auth";
import { db, orgs } from "../src/db";
import { getStripeClient } from "../src/lib/stripe";
import * as githubModule from "../src/lib/github";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  leftJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => Promise<unknown[]> & MockDbChain;
  orderBy: (order?: unknown) => MockDbChain;
  limit: (n: number) => Promise<unknown[]> & MockDbChain;
  offset: (n: number) => Promise<unknown[]>;
  values: (vals?: unknown) => MockDbChain;
  onConflictDoUpdate: (config?: unknown) => MockDbChain;
  returning: (fields?: unknown) => Promise<unknown[]>;
  set: (vals?: unknown) => MockDbChain;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
  insert: (table?: unknown) => MockDbChain;
  update: (table?: unknown) => MockDbChain;
  delete: (table?: unknown) => MockDbChain;
  transaction: <T>(cb: (tx: MockDbClient) => Promise<T>) => Promise<T>;
};
const dbMock = db as unknown as MockDbClient;

const testCallerUserId = "a1111111-1111-1111-1111-111111111111";
const testTargetUserId = "a2222222-2222-2222-2222-222222222222";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const _otherOrgId = "b2222222-2222-2222-2222-222222222222";

const mockAuthUser = {
  id: testCallerUserId,
  email: "admin@devorbit.com",
  name: "adminuser",
  avatarUrl: "https://github.com/adminuser.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_audit_test_123",
  userId: testCallerUserId,
  token: "valid_audit_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Audit-Tester/1.0",
};

const activeSpies: Array<ReturnType<typeof spyOn>> = [];

function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
  activeSpies.push(spy);
  return spy;
}

describe("Task 79: Organization Audit Logs Schema & API Suite", () => {
  afterEach(() => {
    while (activeSpies.length > 0) {
      activeSpies.pop()?.mockRestore();
    }
  });
  describe("GET /api/orgs/[orgId]/audit-logs — Authentication & RBAC", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue(null as never);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-logs`, {
        method: "GET",
      });

      const res = await listAuditLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.error).toContain("Unauthorized");
    });

    it("returns 403 Forbidden if caller has viewer role", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      // Caller has 'viewer' role in orgMemberships
      trackSpy(spyOn(dbMock, "select")).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [{ orgId: testOrgId, role: "viewer" }],
          }),
        }),
      } as unknown as MockDbChain);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-logs`, {
        method: "GET",
      });

      const res = await listAuditLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.error).toContain("Forbidden");
    });

    it("returns 403 Forbidden if caller has contributor role", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      trackSpy(spyOn(dbMock, "select")).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [{ orgId: testOrgId, role: "contributor" }],
          }),
        }),
      } as unknown as MockDbChain);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-logs`, {
        method: "GET",
      });

      const res = await listAuditLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(403);
    });

    it("allows maintainer and owner roles to view audit logs (200 OK)", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      let selectCallCount = 0;
      trackSpy(spyOn(dbMock, "select")).mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          // Role lookup via getUserOrgRole
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }

        if (selectCallCount === 2) {
          // Total count query
          return {
            from: () => ({
              where: async () => [{ count: 1 }],
            }),
          } as unknown as MockDbChain;
        }

        // Paginated rows query
        return {
          from: () => ({
            leftJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    offset: async () => [
                      {
                        id: "log_1",
                        orgId: testOrgId,
                        actorId: testCallerUserId,
                        action: "member.invited",
                        targetType: "user",
                        targetId: "inv_1",
                        metadata: { email: "invited@devorbit.com", role: "contributor" },
                        createdAt: new Date("2026-08-22T10:00:00Z"),
                        actor: {
                          id: testCallerUserId,
                          email: "admin@devorbit.com",
                          githubUsername: "adminuser",
                          avatarUrl: "https://github.com/adminuser.png",
                        },
                      },
                    ],
                  }),
                }),
              }),
            }),
          }),
        } as unknown as MockDbChain;
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-logs`, {
        method: "GET",
      });

      const res = await listAuditLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.logs).toBeDefined();
      expect(body.logs.length).toBe(1);
      expect(body.logs[0].action).toBe("member.invited");
      expect(body.logs[0].actor).toEqual({
        id: testCallerUserId,
        email: "admin@devorbit.com",
        name: "adminuser",
        githubUsername: "adminuser",
        avatarUrl: "https://github.com/adminuser.png",
      });
      expect(body.pagination).toEqual({
        total: 1,
        limit: 50,
        offset: 0,
        hasMore: false,
      });
    });
  });

  describe("GET /api/orgs/[orgId]/audit-logs — System Actors & Edge Cases", () => {
    it("System Actor Handling: gracefully formats actor as null when actor_id is null (e.g. Stripe Webhooks)", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      let selectCallCount = 0;
      trackSpy(spyOn(dbMock, "select")).mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }

        if (selectCallCount === 2) {
          return {
            from: () => ({
              where: async () => [{ count: 1 }],
            }),
          } as unknown as MockDbChain;
        }

        return {
          from: () => ({
            leftJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    offset: async () => [
                      {
                        id: "log_system_1",
                        orgId: testOrgId,
                        actorId: null,
                        action: "billing.downgraded",
                        targetType: "organization",
                        targetId: testOrgId,
                        metadata: { plan: "free", status: "canceled" },
                        createdAt: new Date("2026-08-22T12:00:00Z"),
                        actor: null,
                      },
                    ],
                  }),
                }),
              }),
            }),
          }),
        } as unknown as MockDbChain;
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-logs`, {
        method: "GET",
      });

      const res = await listAuditLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.logs[0].actorId).toBeNull();
      expect(body.logs[0].actor).toBeNull();
      expect(body.logs[0].action).toBe("billing.downgraded");
    });

    it("Pagination: respects limit and page query parameters", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      let selectCallCount = 0;
      trackSpy(spyOn(dbMock, "select")).mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }

        if (selectCallCount === 2) {
          return {
            from: () => ({
              where: async () => [{ count: 100 }],
            }),
          } as unknown as MockDbChain;
        }

        return {
          from: () => ({
            leftJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: (lim: number) => ({
                    offset: async (off: number) => {
                      expect(lim).toBe(10);
                      expect(off).toBe(20); // page 3 with limit 10 -> offset 20
                      return new Array(10).fill(null).map((_, i) => ({
                        id: `log_page_${i}`,
                        orgId: testOrgId,
                        actorId: testCallerUserId,
                        action: "member.role_updated",
                        targetType: "user",
                        targetId: `user_${i}`,
                        metadata: {},
                        createdAt: new Date(),
                        actor: null,
                      }));
                    },
                  }),
                }),
              }),
            }),
          }),
        } as unknown as MockDbChain;
      });

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/audit-logs?limit=10&page=3`,
        { method: "GET" }
      );

      const res = await listAuditLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.pagination).toEqual({
        total: 100,
        limit: 10,
        offset: 20,
        hasMore: true,
      });
      expect(body.logs.length).toBe(10);
    });

    it("rejects invalid query parameters with 400 Bad Request", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      trackSpy(spyOn(dbMock, "select")).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [{ orgId: testOrgId, role: "owner" }],
          }),
        }),
      } as unknown as MockDbChain);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/audit-logs?limit=-5`,
        { method: "GET" }
      );

      const res = await listAuditLogsGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("Invalid query parameters");
    });
  });

  describe("Mutation Route Integration — Behind-the-Scenes Audit Writing", () => {
    it("Changing a team member's role (Task 71) successfully writes a 'member.role_updated' event", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      // Mock user role verification
      let selectCount = 0;
      trackSpy(spyOn(dbMock, "select")).mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          // Caller role
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }

        // Target membership lookup
        return {
          from: () => ({
            where: () => ({
              limit: async () => [
                {
                  id: "membership_123",
                  role: "contributor",
                  userId: testTargetUserId,
                },
              ],
            }),
          }),
        } as unknown as MockDbChain;
      });

      trackSpy(spyOn(dbMock, "update")).mockReturnValue({
        set: () => ({
          where: () => ({
            returning: async () => [
              {
                id: "membership_123",
                orgId: testOrgId,
                userId: testTargetUserId,
                role: "maintainer",
                updatedAt: new Date(),
              },
            ],
          }),
        }),
      } as unknown as MockDbChain);

      trackSpy(spyOn(dbMock, "transaction")).mockImplementation(async (run) =>
        run({
          ...dbMock,
          update: (table) => dbMock.update(table),
          select: (fields) => {
            if ((fields as { id?: unknown } | undefined)?.id === orgs.id) {
              return {
                from: () => ({ where: () => ({ for: async () => [{ id: testOrgId }] }) }),
              } as unknown as MockDbChain;
            }
            return dbMock.select(fields);
          },
        })
      );

      let auditValues: Record<string, unknown> | null = null;
      trackSpy(spyOn(dbMock, "insert")).mockReturnValue({
        values: (vals: unknown) => {
          auditValues = vals as Record<string, unknown>;
          return {
            returning: async () => [{ id: "audit_role_updated_1" }],
          };
        },
      } as unknown as MockDbChain);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testTargetUserId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "maintainer" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testTargetUserId }),
      });

      expect(res.status).toBe(200);
      const logged = auditValues as Record<string, unknown> | null;
      expect(logged).not.toBeNull();
      expect(logged?.orgId).toBe(testOrgId);
      expect(logged?.actorId).toBe(testCallerUserId);
      expect(logged?.action).toBe("member.role_updated");
      expect(logged?.targetType).toBe("user");
      expect(logged?.targetId).toBe(testTargetUserId);
      expect(logged?.metadata).toEqual({
        previousRole: "contributor",
        newRole: "maintainer",
      });
    });

    it("Activating a repository (Task 47) writes 'repo.activated' audit log", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      let selectCount = 0;
      trackSpy(spyOn(dbMock, "select")).mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // Caller role
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }

        if (selectCount === 2) {
          // Org details
          return {
            from: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: testOrgId,
                    plan: "pro",
                    githubInstallationId: "inst_12345",
                  },
                ],
              }),
            }),
          } as unknown as MockDbChain;
        }

        if (selectCount === 3) {
          // Cross-org guard (foreign repo check)
          return {
            from: () => ({
              where: () => ({
                limit: async () => [],
              }),
            }),
          } as unknown as MockDbChain;
        }

        if (selectCount === 4) {
          // Existing repo check
          return {
            from: () => ({
              where: () => ({
                limit: async () => [],
              }),
            }),
          } as unknown as MockDbChain;
        }

        // Active repos list / destinations
        return {
          from: () => ({
            where: () => {
              const res: any = Promise.resolve([]);
              res.limit = async () => [];
              return res;
            },
          }),
        } as unknown as MockDbChain;
      });

      trackSpy(spyOn(githubModule, "getInstallationOctokit")).mockReturnValue({
        paginate: async () => [{ id: "998877", full_name: "devorbit/repo-test" }],
        rest: {
          apps: { listReposAccessibleToInstallation: {} },
        },
      } as never);

      let insertedAuditAction: any = null;
      let insertedAuditTarget: any = null;

      trackSpy(spyOn(dbMock, "insert")).mockImplementation((_table?: unknown) => {
        return {
          values: (vals: unknown) => {
            const row = vals as Record<string, unknown>;
            if (row.action) {
              insertedAuditAction = String(row.action);
              insertedAuditTarget = String(row.targetId);
            }
            return {
              onConflictDoUpdate: () => ({
                returning: async () => [
                  {
                    id: "repo_new_uuid",
                    orgId: testOrgId,
                    fullName: "devorbit/repo-test",
                    githubRepoId: "998877",
                  },
                ],
              }),
              returning: async () => [{ id: "audit_log_repo_1" }],
            };
          },
        } as unknown as MockDbChain;
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          github_repo_id: "998877",
          full_name: "devorbit/repo-test",
          default_branch: "main",
        }),
      });

      const res = await activateRepoPost(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(201);
      expect(insertedAuditAction as string).toBe("repo.activated");
      expect(insertedAuditTarget as string).toBe("repo_new_uuid");
    });

    it("Creating a guardrail (Task 60) writes 'guardrail.created' audit log", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
        user: mockAuthUser,
        session: mockAuthSession,
      } as never);

      trackSpy(spyOn(dbMock, "select")).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
          }),
        }),
      } as unknown as MockDbChain);

      let capturedAction: any = null;
      let capturedTargetType: any = null;

      trackSpy(spyOn(dbMock, "insert")).mockImplementation(() => {
        return {
          values: (vals: unknown) => {
            const row = vals as Record<string, unknown>;
            if (row.action) {
              capturedAction = String(row.action);
              capturedTargetType = String(row.targetType);
            }
            return {
              returning: async () => [
                {
                  id: "guardrail_uuid_1",
                  orgId: testOrgId,
                  name: "No Secrets Rule",
                  description: "Block API keys",
                  severity: "strict",
                  isActive: true,
                },
              ],
            };
          },
        } as unknown as MockDbChain;
      });

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "No Secrets Rule",
          description: "Block API keys",
          severity: "strict",
        }),
      });

      const res = await createGuardrailPost(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(201);
      expect(capturedAction).toBe("guardrail.created");
      expect(capturedTargetType).toBe("guardrail");
    });

    it("Stripe webhook plan downgrade writes 'billing.downgraded' audit log with null actorId", async () => {
      process.env.STRIPE_WEBHOOK_SECRET = "whsec_audit_test_secret";
      const stripe = getStripeClient();

      trackSpy(spyOn(dbMock, "select")).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [{ id: testOrgId }],
          }),
        }),
      } as unknown as MockDbChain);

      trackSpy(spyOn(dbMock, "update")).mockReturnValue({
        set: () => ({
          where: async () => [],
        }),
      } as unknown as MockDbChain);

      let capturedAuditValues: any = null;
      trackSpy(spyOn(dbMock, "insert")).mockReturnValue({
        values: (vals: unknown) => {
          capturedAuditValues = vals as Record<string, unknown>;
          return {
            returning: async () => [{ id: "audit_stripe_1" }],
          };
        },
      } as unknown as MockDbChain);

      const eventPayload = {
        id: "evt_test_sub_deleted",
        object: "event",
        type: "customer.subscription.deleted",
        data: {
          object: {
            id: "sub_123",
            customer: "cus_123",
            status: "canceled",
          },
        },
      };

      const rawPayload = JSON.stringify(eventPayload);
      const signature = await stripe.webhooks.generateTestHeaderStringAsync({
        payload: rawPayload,
        secret: "whsec_audit_test_secret",
      });

      const req = new NextRequest("http://localhost:3000/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": signature },
        body: rawPayload,
      });

      const res = await stripeWebhookPost(req);
      expect(res.status).toBe(200);
      const logged = capturedAuditValues as Record<string, unknown>;
      expect(logged).not.toBeNull();
      expect(logged.orgId).toBe(testOrgId);
      expect(logged.actorId).toBeNull();
      expect(logged.action).toBe("billing.downgraded");
      expect(logged.targetType).toBe("organization");
    });
  });
});
