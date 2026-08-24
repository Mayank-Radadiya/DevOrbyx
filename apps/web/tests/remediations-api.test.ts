import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";

process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_stripe_webhook_tests";
process.env.STRIPE_WEBHOOK_SECRET =
  process.env.STRIPE_WEBHOOK_SECRET || "whsec_stripe_webhook_tests";

import { GET, POST } from "../src/app/api/orgs/[orgId]/repos/[repoId]/remediations/route";
import { POST as RETRY_POST } from "../src/app/api/orgs/[orgId]/repos/[repoId]/remediations/[taskId]/retry/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import * as temporal from "../src/lib/temporal";
import * as auditLogger from "../src/lib/audit-logger";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbClient = {
  select: (fields?: unknown) => any;
  insert: (table?: unknown) => any;
  update: (table?: unknown) => any;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testViolationId = "d1111111-1111-1111-1111-111111111111";
const testTaskId = "e1111111-1111-1111-1111-111111111111";

const mockAuthUser = {
  id: testUserId,
  email: "dev@devorbit.com",
  name: "Developer",
  avatarUrl: "https://github.com/dev.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_remediation_test_123",
  userId: testUserId,
  token: "valid_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Remediation-Tester/1.0",
};

let activeSpies: Array<{ mockRestore: () => void }> = [];

import { beforeEach } from "bun:test";

describe("Task 115: Remediation Data APIs (/api/orgs/[orgId]/repos/[repoId]/remediations)", () => {
  beforeEach(() => {
    activeSpies.push(spyOn(auditLogger, "logAuditAction").mockResolvedValue({} as any));
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("GET /api/orgs/[orgId]/repos/[repoId]/remediations", () => {
    it("returns 401 Unauthorized if user is unauthenticated", async () => {
      activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(null));

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/remediations`
      );
      const res = await GET(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Unauthorized");
    });

    it("returns 403 Forbidden if user lacks membership in the organization", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );

      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => ({
          from: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }))
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/remediations`
      );
      const res = await GET(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("Forbidden");
    });

    it("returns 400 if repository ID format is invalid", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );

      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "viewer" }],
            }),
          }),
        }))
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/invalid-uuid/remediations`
      );
      const res = await GET(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: "invalid-uuid" }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Invalid repository ID");
    });

    it("returns 404 if repository does not exist in the organization", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );

      let selectCalls = 0;
      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          selectCalls++;
          if (selectCalls === 1) {
            // RBAC role query
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "viewer" }],
                }),
              }),
            };
          }
          // Repo existence query
          return {
            from: () => ({
              where: () => ({
                limit: async () => [],
              }),
            }),
          };
        })
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/remediations`
      );
      const res = await GET(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toContain("Repository not found");
    });

    it("returns 200 with list of remediation tasks joined with guardrail violation info", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );

      let selectCalls = 0;
      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          selectCalls++;
          if (selectCalls === 1) {
            // RBAC role query
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "viewer" }],
                }),
              }),
            };
          }
          if (selectCalls === 2) {
            // Repo check
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: testRepoId }],
                }),
              }),
            };
          }
          // Remediation tasks query
          return {
            from: () => ({
              leftJoin: () => ({
                leftJoin: () => ({
                  where: () => ({
                    orderBy: () => ({
                      limit: async () => [
                        {
                          id: testTaskId,
                          orgId: testOrgId,
                          repoId: testRepoId,
                          guardrailLogId: testViolationId,
                          status: "committed",
                          prUrl: "https://github.com/devorbyx/core/pull/123",
                          prNumber: 123,
                          errorMessage: null,
                          createdAt: new Date("2026-08-23T10:00:00Z"),
                          updatedAt: new Date("2026-08-23T10:05:00Z"),
                          violation: {
                            id: testViolationId,
                            filePath: "src/auth/jwt.ts",
                            severity: "critical",
                            message: "Weak HMAC secret detected",
                            pullRequestNumber: 45,
                            guardrailId: "g-1",
                            guardrailName: "Secret Guardrail",
                          },
                        },
                      ],
                    }),
                  }),
                }),
              }),
            }),
          };
        })
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/remediations`
      );
      const res = await GET(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.tasks).toBeArray();
      expect(data.tasks.length).toBe(1);
      expect(data.tasks[0].id).toBe(testTaskId);
      expect(data.tasks[0].status).toBe("committed");
      expect(data.tasks[0].prUrl).toBe("https://github.com/devorbyx/core/pull/123");
      expect(data.tasks[0].violation?.filePath).toBe("src/auth/jwt.ts");
      expect(data.tasks[0].violation?.guardrailName).toBe("Secret Guardrail");
    });
  });

  describe("POST /api/orgs/[orgId]/repos/[repoId]/remediations (Manual Trigger)", () => {
    it("returns 403 Forbidden if user is a viewer", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );

      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "viewer" }],
            }),
          }),
        }))
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/remediations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guardrailLogId: testViolationId }),
        }
      );
      const res = await POST(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("Forbidden: Insufficient permissions");
    });

    it("returns 403 Forbidden if user is a contributor (only maintainer/owner allowed)", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );

      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "contributor" }],
            }),
          }),
        }))
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/remediations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guardrailLogId: testViolationId }),
        }
      );
      const res = await POST(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(403);
    });

    it("returns 400 when guardrailLogId payload is missing or not a UUID", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );

      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
          }),
        }))
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/remediations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guardrailLogId: "not-a-uuid" }),
        }
      );
      const res = await POST(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Validation failed");
    });

    it("returns 409 Conflict if a remediation task already exists for this violation (Idempotency)", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );

      let selectCalls = 0;
      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          selectCalls++;
          if (selectCalls === 1) {
            // RBAC check
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
                }),
              }),
            };
          }
          if (selectCalls === 2) {
            // Repo check
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [
                    { id: testRepoId, fullName: "devorbyx/core", isActive: true },
                  ],
                }),
              }),
            };
          }
          if (selectCalls === 3) {
            // Guardrail violation log check
            return {
              from: () => ({
                leftJoin: () => ({
                  where: () => ({
                    limit: async () => [
                      {
                        id: testViolationId,
                        filePath: "src/main.ts",
                        message: "Violation",
                        severity: "critical",
                        guardrailName: "Policy",
                      },
                    ],
                  }),
                }),
              }),
            };
          }
          // Idempotency check: existing task found!
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: "existing-task-id", status: "generating" }],
              }),
            }),
          };
        })
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/remediations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guardrailLogId: testViolationId }),
        }
      );
      const res = await POST(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(409);
      const data = await res.json();
      expect(data.error).toContain("already exists");
      expect(data.existingTaskId).toBe("existing-task-id");
    });

    it("returns 201 Created, inserts task with status pending, and kicks off AutoFixWorkflow", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );

      let workflowTriggeredWith: unknown = null;
      activeSpies.push(
        spyOn(temporal, "startAutoFixWorkflow").mockImplementation(async (opts) => {
          workflowTriggeredWith = opts;
          return { workflowId: `autofix-${opts.taskId}` } as any;
        })
      );

      let selectCalls = 0;
      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          selectCalls++;
          if (selectCalls === 1) {
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
                }),
              }),
            };
          }
          if (selectCalls === 2) {
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [
                    { id: testRepoId, fullName: "devorbyx/core", isActive: true },
                  ],
                }),
              }),
            };
          }
          if (selectCalls === 3) {
            return {
              from: () => ({
                leftJoin: () => ({
                  where: () => ({
                    limit: async () => [
                      {
                        id: testViolationId,
                        filePath: "src/crypto.ts",
                        message: "Insecure cipher",
                        severity: "critical",
                        guardrailName: "Crypto Rule",
                      },
                    ],
                  }),
                }),
              }),
            };
          }
          // Idempotency check: no existing task
          return {
            from: () => ({
              where: () => ({
                limit: async () => [],
              }),
            }),
          };
        })
      );

      activeSpies.push(
        spyOn(dbMock, "insert").mockImplementation(() => ({
          values: () => ({
            returning: async () => [
              {
                id: testTaskId,
                orgId: testOrgId,
                repoId: testRepoId,
                guardrailLogId: testViolationId,
                status: "pending",
                prUrl: null,
                prNumber: null,
                errorMessage: null,
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ],
          }),
        }))
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/remediations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guardrailLogId: testViolationId }),
        }
      );
      const res = await POST(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.task.id).toBe(testTaskId);
      expect(data.task.status).toBe("pending");
      expect(workflowTriggeredWith).toBeDefined();
      expect((workflowTriggeredWith as any).taskId).toBe(testTaskId);
      expect((workflowTriggeredWith as any).filePath).toBe("src/crypto.ts");
    });
  });

  describe("POST /api/orgs/[orgId]/repos/[repoId]/remediations/[taskId]/retry", () => {
    it("resets task status to pending and restarts workflow for maintainers", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: mockAuthUser,
          session: mockAuthSession,
        })
      );

      let selectCalls = 0;
      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          selectCalls++;
          if (selectCalls === 1) {
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "owner" }],
                }),
              }),
            };
          }
          if (selectCalls === 2) {
            // Repo check
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: testRepoId }],
                }),
              }),
            };
          }
          if (selectCalls === 3) {
            // Task check
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [
                    {
                      id: testTaskId,
                      orgId: testOrgId,
                      repoId: testRepoId,
                      guardrailLogId: testViolationId,
                      status: "failed",
                      createdAt: new Date(),
                    },
                  ],
                }),
              }),
            };
          }
          // Violation check
          return {
            from: () => ({
              leftJoin: () => ({
                where: () => ({
                  limit: async () => [
                    {
                      filePath: "src/server.ts",
                      message: "Error",
                      guardrailName: "Server Rule",
                    },
                  ],
                }),
              }),
            }),
          };
        })
      );

      activeSpies.push(
        spyOn(dbMock, "update").mockImplementation(() => ({
          set: () => ({
            where: () => ({
              returning: async () => [
                {
                  id: testTaskId,
                  orgId: testOrgId,
                  repoId: testRepoId,
                  guardrailLogId: testViolationId,
                  status: "pending",
                  prUrl: null,
                  prNumber: null,
                  errorMessage: null,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                },
              ],
            }),
          }),
        }))
      );

      let restarted = false;
      activeSpies.push(
        spyOn(temporal, "startAutoFixWorkflow").mockImplementation(async () => {
          restarted = true;
          return {} as any;
        })
      );

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/remediations/${testTaskId}/retry`,
        { method: "POST" }
      );
      const res = await RETRY_POST(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, taskId: testTaskId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.task.status).toBe("pending");
      expect(restarted).toBe(true);
    });
  });
});
