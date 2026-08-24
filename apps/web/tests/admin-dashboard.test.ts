import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  requireSuperAdmin,
  withSuperAdmin,
  UnauthorizedError,
  ForbiddenError,
} from "../src/lib/auth-utils";
import { auth } from "../src/lib/auth";
import {
  getPlatformKpis,
  getRecentPlatformActivity,
  getTemporalTelemetry,
  searchOrganizations,
  resetTelemetryCache,
  setMockTemporalTelemetryForTesting,
} from "../src/lib/admin/telemetry";
import {
  toggleMaintenanceModeAction,
  searchOrganizationsAction,
} from "../src/app/admin/overview/actions";
import { proxy } from "../src/proxy";
import { db, readDb, users, orgs, repos, aiActions, orgMemberships } from "@/db";
import { resetMaintenanceModeCache } from "../src/lib/maintenance";

type MockDbClient = {
  select: (fields?: unknown) => unknown;
  insert: (table?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbClient;
const readDbMock = readDb as unknown as MockDbClient;

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const SUPER_ADMIN_USER_ID = "00000000-0000-0000-0000-000000000001";
const STANDARD_USER_ID = "00000000-0000-0000-0000-000000000002";

function mockSessionForUser(userId: string, isSuperAdmin = false) {
  return {
    user: {
      id: userId,
      email: isSuperAdmin ? "admin@devorbit.internal" : "dev@customer.io",
      name: isSuperAdmin ? "devorbit-admin" : "standard-dev",
      githubUsername: isSuperAdmin ? "devorbit-admin" : "standard-dev",
      githubId: isSuperAdmin ? "gh_admin_1" : "gh_user_2",
      avatarUrl: null,
      emailVerified: true,
      isSuperAdmin,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    session: {
      id: `sess_${userId}`,
      userId,
      token: `token_${userId}`,
      expiresAt: new Date(Date.now() + 3600000),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: "127.0.0.1",
      userAgent: "TestAgent/1.0",
    },
  };
}

describe("Task 101: Super-Admin Telemetry & System Health Dashboard", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    resetTelemetryCache();
    resetMaintenanceModeCache();
    setMockTemporalTelemetryForTesting(null);
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    resetTelemetryCache();
    resetMaintenanceModeCache();
    setMockTemporalTelemetryForTesting(null);
  });

  describe("Schema & Model Validation", () => {
    it("users table schema contains is_super_admin boolean with default false", () => {
      expect(users.isSuperAdmin).toBeDefined();
      expect(users.isSuperAdmin.name).toBe("is_super_admin");
      expect(users.isSuperAdmin.dataType).toBe("boolean");
      expect(users.isSuperAdmin.hasDefault).toBe(true);
    });
  });

  describe("Zero-Trust Super Admin Verification (The Privilege Escalation Test)", () => {
    it("rejects unauthenticated requests with UnauthorizedError (401)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(getSessionSpy);

      expect(async () => {
        await requireSuperAdmin(new Headers());
      }).toThrow(UnauthorizedError);
    });

    it("rejects authenticated standard users with ForbiddenError (403)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(
        mockSessionForUser(STANDARD_USER_ID, false)
      );
      activeSpies.push(getSessionSpy);

      // Mock database returning isSuperAdmin: false
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ isSuperAdmin: false }]),
          }),
        }),
      }));
      activeSpies.push(selectSpy);

      expect(async () => {
        await requireSuperAdmin(new Headers());
      }).toThrow(ForbiddenError);
    });

    it("authorizes a super admin when PostgreSQL authoritative record has isSuperAdmin: true", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(
        mockSessionForUser(SUPER_ADMIN_USER_ID, true)
      );
      activeSpies.push(getSessionSpy);

      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ isSuperAdmin: true }]),
          }),
        }),
      }));
      activeSpies.push(selectSpy);

      const session = await requireSuperAdmin(new Headers());
      expect(session).toBeDefined();
      expect(session.user.id).toBe(SUPER_ADMIN_USER_ID);
    });

    it("withSuperAdmin route wrapper returns 401 when unauthenticated", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(getSessionSpy);

      const handler = withSuperAdmin(async () => new Response("ok"));
      const req = new NextRequest("http://localhost:3000/api/admin/metrics");
      const res = await handler(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Unauthorized");
    });

    it("withSuperAdmin route wrapper returns 403 when standard user attempts access", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(
        mockSessionForUser(STANDARD_USER_ID, false)
      );
      activeSpies.push(getSessionSpy);

      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ isSuperAdmin: false }]),
          }),
        }),
      }));
      activeSpies.push(selectSpy);

      const handler = withSuperAdmin(async () => new Response("ok"));
      const req = new NextRequest("http://localhost:3000/api/admin/metrics");
      const res = await handler(req);

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("Forbidden");
    });

    it("withSuperAdmin route wrapper executes successfully for authenticated super admin", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(
        mockSessionForUser(SUPER_ADMIN_USER_ID, true)
      );
      activeSpies.push(getSessionSpy);

      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ isSuperAdmin: true }]),
          }),
        }),
      }));
      activeSpies.push(selectSpy);

      const handler = withSuperAdmin(async (_req, { user }) => {
        return Response.json({ success: true, admin: user.name });
      });

      const req = new NextRequest("http://localhost:3000/api/admin/metrics");
      const res = await handler(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.admin).toBe("devorbit-admin");
    });

    it("proxy middleware redirects unauthenticated users accessing /admin/overview to /sign-in", async () => {
      const request = new NextRequest("http://localhost:3000/admin/overview");
      const response = await proxy(request);

      expect(response.status).toBe(307);
      const location = response.headers.get("location");
      expect(location).toBeDefined();
      expect(location).toContain("/sign-in");
      expect(location).toContain("callbackUrl=%2Fadmin%2Foverview");
    });
  });

  describe("Platform KPI Aggregation & Caching", () => {
    it("aggregates platform metrics via Drizzle count queries", async () => {
      const selectSpy = spyOn(readDbMock, "select").mockImplementation(() => ({
        from: (table: unknown) => {
          let rowCount = 10;
          if (table === users) rowCount = 142;
          if (table === orgs) rowCount = 28;
          if (table === repos) rowCount = 65;
          if (table === aiActions) rowCount = 380;

          return {
            where: () => Promise.resolve([{ count: Math.floor(rowCount / 2) }]),
            then: (resolve: (val: unknown) => unknown) =>
              Promise.resolve([{ count: rowCount }]).then(resolve),
          };
        },
      }));
      activeSpies.push(selectSpy);

      const kpis = await getPlatformKpis({ forceFresh: true });

      expect(kpis.totalUsers).toBe(142);
      expect(kpis.totalOrgs).toBe(28);
      expect(kpis.totalRepos).toBe(65);
      expect(kpis.totalAiActions).toBe(380);
      expect(kpis.status).toBe("healthy");
      expect(kpis.isStale).toBe(false);
    });

    it("caches KPI metrics within 5-minute TTL without re-querying the database", async () => {
      let callCount = 0;
      const selectSpy = spyOn(readDbMock, "select").mockImplementation(() => {
        callCount++;
        return {
          from: () => ({
            where: () => Promise.resolve([{ count: 5 }]),
            then: (resolve: (val: unknown) => unknown) =>
              Promise.resolve([{ count: 10 }]).then(resolve),
          }),
        };
      });
      activeSpies.push(selectSpy);

      const firstCall = await getPlatformKpis();
      const initialCount = callCount;

      const secondCall = await getPlatformKpis();
      expect(callCount).toBe(initialCount); // Cached, no new DB calls
      expect(secondCall.totalUsers).toBe(firstCall.totalUsers);

      // Force fresh bypasses cache
      await getPlatformKpis({ forceFresh: true });
      expect(callCount).toBeGreaterThan(initialCount);
    });

    it("falls back gracefully when database fails or times out", async () => {
      const selectSpy = spyOn(readDbMock, "select").mockImplementation(() => {
        throw new Error("PostgreSQL connection timeout");
      });
      activeSpies.push(selectSpy);

      const kpis = await getPlatformKpis({ forceFresh: true });
      expect(kpis.status).toBe("unavailable");
      expect(kpis.isStale).toBe(true);
      expect(kpis.totalUsers).toBe(0);
      expect(kpis.errorMessage).toContain("PostgreSQL connection timeout");
    });
  });

  describe("Recent Activity Feed", () => {
    it("retrieves and unifies recent organizations and user registrations sorted newest first", async () => {
      const now = Date.now();
      const mockOrgs = [
        {
          id: "org-1",
          name: "Stark Industries",
          slug: "stark-industries",
          plan: "enterprise",
          onboardingCompleted: true,
          createdAt: new Date(now - 1000),
        },
      ];
      const mockUsers = [
        {
          id: "user-1",
          githubUsername: "tonystark",
          email: "tony@stark.com",
          avatarUrl: null,
          isSuperAdmin: true,
          createdAt: new Date(now - 500),
        },
        {
          id: "user-2",
          githubUsername: "peterparker",
          email: "peter@dailybugle.com",
          avatarUrl: null,
          isSuperAdmin: false,
          createdAt: new Date(now - 2000),
        },
      ];

      const selectSpy = spyOn(readDbMock, "select").mockImplementation(() => ({
        from: (table: unknown) => ({
          orderBy: () => ({
            limit: () => Promise.resolve(table === orgs ? mockOrgs : mockUsers),
          }),
        }),
      }));
      activeSpies.push(selectSpy);

      const feed = await getRecentPlatformActivity(50);
      expect(feed.length).toBe(3);

      // Check chronological order (newest first)
      expect(feed[0].title).toBe("tonystark"); // -500ms
      expect(feed[0].type).toBe("user_registered");
      expect(feed[0].badgeText).toBe("SUPER ADMIN");

      expect(feed[1].title).toBe("Stark Industries"); // -1000ms
      expect(feed[1].type).toBe("organization_created");
      expect(feed[1].badgeText).toBe("ENTERPRISE");

      expect(feed[2].title).toBe("peterparker"); // -2000ms
      expect(feed[2].type).toBe("user_registered");
      expect(feed[2].badgeText).toBe("DEVELOPER");
    });
  });

  describe("System Health & Temporal Telemetry", () => {
    it("returns telemetry metrics for background worker queues", async () => {
      setMockTemporalTelemetryForTesting({
        isConnected: true,
        clusterAddress: "localhost:7233",
        status: "healthy",
        activeQueues: {
          ingestion: {
            name: "devorbyx-ingestion-queue",
            workflowType: "RepoIngestionWorkflow",
            runningCount: 2,
            status: "normal",
          },
          prReview: {
            name: "devorbyx-ingestion-queue",
            workflowType: "PRReviewWorkflow",
            runningCount: 5,
            status: "normal",
          },
          issueTriage: {
            name: "devorbyx-ingestion-queue",
            workflowType: "IssueTriageWorkflow",
            runningCount: 0,
            status: "idle",
          },
        },
        totalRunningWorkflows: 7,
        latencyMs: 12,
        lastChecked: new Date(),
      });

      const telemetry = await getTemporalTelemetry();
      expect(telemetry.isConnected).toBe(true);
      expect(telemetry.status).toBe("healthy");
      expect(telemetry.totalRunningWorkflows).toBe(7);
      expect(telemetry.activeQueues.prReview.runningCount).toBe(5);
    });

    it("fails safely and returns unreachable status when Temporal cluster is offline", async () => {
      setMockTemporalTelemetryForTesting({
        isConnected: false,
        clusterAddress: "localhost:7233",
        status: "unreachable",
        activeQueues: {
          ingestion: {
            name: "devorbyx-ingestion-queue",
            workflowType: "RepoIngestionWorkflow",
            runningCount: 0,
            status: "idle",
          },
          prReview: {
            name: "devorbyx-ingestion-queue",
            workflowType: "PRReviewWorkflow",
            runningCount: 0,
            status: "idle",
          },
          issueTriage: {
            name: "devorbyx-ingestion-queue",
            workflowType: "IssueTriageWorkflow",
            runningCount: 0,
            status: "idle",
          },
        },
        totalRunningWorkflows: 0,
        latencyMs: 100,
        lastChecked: new Date(),
        errorMessage: "Connection refused to Temporal cluster",
      });

      const telemetry = await getTemporalTelemetry();
      expect(telemetry.isConnected).toBe(false);
      expect(telemetry.status).toBe("unreachable");
      expect(telemetry.errorMessage).toContain("Connection refused");
    });
  });

  describe("Maintenance Mode Quick-Toggle Action", () => {
    it("allows a super-admin to toggle maintenance mode", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(
        mockSessionForUser(SUPER_ADMIN_USER_ID, true)
      );
      activeSpies.push(getSessionSpy);

      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ isSuperAdmin: true }]),
          }),
        }),
      }));
      activeSpies.push(selectSpy);

      const insertSpy = spyOn(dbMock, "insert").mockImplementation(() => ({
        values: () => ({
          onConflictDoUpdate: () => Promise.resolve(),
        }),
      }));
      activeSpies.push(insertSpy);

      const result = await toggleMaintenanceModeAction(true);
      expect(result.success).toBe(true);
      expect(result.maintenanceMode).toBe(true);
    });

    it("blocks a standard user from toggling maintenance mode", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(
        mockSessionForUser(STANDARD_USER_ID, false)
      );
      activeSpies.push(getSessionSpy);

      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ isSuperAdmin: false }]),
          }),
        }),
      }));
      activeSpies.push(selectSpy);

      const result = await toggleMaintenanceModeAction(true);
      expect(result.success).toBe(false);
      expect(result.error).toContain("Forbidden");
    });
  });

  describe("Organization Search & Read-Only Tenant Inspector", () => {
    it("accurately retrieves matching organization metadata and associated resource counts", async () => {
      const mockMatchedOrg = {
        id: "org-uuid-12345",
        name: "Acme Corporation",
        slug: "acme-corp",
        plan: "pro",
        onboardingCompleted: true,
        githubInstallationId: "gh_inst_9999",
        stripeCustomerId: "cus_12345678",
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const selectSpy = spyOn(readDbMock, "select").mockImplementation(() => ({
        from: (table: unknown) => {
          if (table === orgs) {
            return {
              where: () => ({
                orderBy: () => ({
                  limit: () => Promise.resolve([mockMatchedOrg]),
                }),
              }),
            };
          }
          if (table === repos) {
            return { where: () => Promise.resolve([{ count: 4 }]) };
          }
          if (table === orgMemberships) {
            return { where: () => Promise.resolve([{ count: 8 }]) };
          }
          if (table === aiActions) {
            return { where: () => Promise.resolve([{ count: 42 }]) };
          }
          return { where: () => Promise.resolve([{ count: 0 }]) };
        },
      }));
      activeSpies.push(selectSpy);

      const results = await searchOrganizations("acme");
      expect(results.length).toBe(1);

      const org = results[0];
      expect(org.id).toBe("org-uuid-12345");
      expect(org.slug).toBe("acme-corp");
      expect(org.plan).toBe("pro");
      expect(org.onboardingCompleted).toBe(true);
      expect(org.repoCount).toBe(4);
      expect(org.memberCount).toBe(8);
      expect(org.aiActionsCount).toBe(42);
      expect(org.githubInstallationId).toBe("gh_inst_9999");
    });

    it("returns empty array for empty search queries without hitting the database", async () => {
      const results = await searchOrganizations("   ");
      expect(results).toEqual([]);
    });

    it("searchOrganizationsAction Server Action blocks non-super-admins", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(
        mockSessionForUser(STANDARD_USER_ID, false)
      );
      activeSpies.push(getSessionSpy);

      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ isSuperAdmin: false }]),
          }),
        }),
      }));
      activeSpies.push(selectSpy);

      const res = await searchOrganizationsAction("acme");
      expect(res.success).toBe(false);
      expect(res.results).toEqual([]);
      expect(res.error).toContain("Forbidden");
    });
  });
});
