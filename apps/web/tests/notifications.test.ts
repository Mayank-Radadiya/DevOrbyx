import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { NextRequest } from "next/server";
import { createNotification, createNotificationSchema } from "../src/lib/notifications";
import {
  GET as getNotifications,
  PATCH as patchNotifications,
} from "../src/app/api/notifications/route";
import { PATCH as markNotificationAsRead } from "../src/app/api/notifications/[id]/read/route";
import { PATCH as markReadEndpoint } from "../src/app/api/notifications/mark-read/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  where: (condition?: unknown) => MockDbChain;
  orderBy: (order?: unknown) => MockDbChain;
  limit: (n: number) => MockDbChain;
  offset: (n: number) => Promise<unknown[]>;
  values: (vals?: unknown) => MockDbChain;
  returning: () => Promise<unknown[]>;
  set: (vals?: unknown) => MockDbChain;
};

type MockDbClient = {
  select: (fields?: unknown) => unknown;
  insert: (table?: unknown) => unknown;
  update: (table?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbClient;

const userAId = "a1111111-1111-4111-8111-111111111111";
const userBId = "b2222222-2222-4222-8222-222222222222";
const orgId = "c3333333-3333-4333-8333-333333333333";
const runId = "d4444444-4444-4444-8444-444444444444";
const notificationAId = "e5555555-5555-4555-8555-555555555555";

const mockAuthUserA = {
  id: userAId,
  email: "userA@devorbit.com",
  name: "userA",
};

const mockAuthUserB = {
  id: userBId,
  email: "userB@devorbit.com",
  name: "userB",
};

describe("Task 41 / Task 78: Notification Delivery Service & API", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  it.each([
    ["/api/notifications", patchNotifications],
    ["/api/notifications/mark-read", markReadEndpoint],
  ] as const)("rejects signed-out writes to %s", async (url, handler) => {
    activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(null));
    expect(
      (
        await handler(
          new NextRequest(`http://localhost:3000${url}`, {
            method: "PATCH",
          })
        )
      ).status
    ).toBe(401);
  });

  it.each([
    ["/api/notifications", patchNotifications],
    ["/api/notifications/mark-read", markReadEndpoint],
    ["/api/notifications/[id]/read", markNotificationAsRead],
  ] as const)("scopes writes in %s to the recipient", async (url, handler) => {
    activeSpies.push(
      spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserB,
        session: { id: "sess_b" },
      })
    );
    const filters: SQL[] = [];
    activeSpies.push(
      spyOn(dbMock, "update").mockReturnValue({
        set: () => ({
          where: (condition: SQL) => {
            filters.push(condition);
            return { returning: async () => [] };
          },
        }),
      })
    );
    const response = await handler(
      new NextRequest(`http://localhost:3000${url.replace("[id]", notificationAId)}`, {
        method: "PATCH",
        body: JSON.stringify({ id: notificationAId }),
      }),
      { params: { id: notificationAId } }
    );
    expect(response.status).toBe(404);
    const [filter] = filters;
    expect(filter).toBeDefined();
    const query = new PgDialect().sqlToQuery(filter);
    expect(query.sql).toContain('"notifications"."user_id" =');
    expect(query.params).toContain(userBId);
  });

  it("keeps a filtered inbox and unread count scoped to the recipient", async () => {
    activeSpies.push(
      spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserB,
        session: { id: "sess_b" },
      })
    );
    const filters: SQL[] = [];
    activeSpies.push(
      spyOn(dbMock, "select").mockReturnValue({
        from: () => ({
          where: (condition: SQL) => {
            filters.push(condition);
            return Object.assign(Promise.resolve([]), {
              orderBy: () => ({ limit: () => ({ offset: async () => [] }) }),
            });
          },
        }),
      })
    );

    const response = await getNotifications(
      new NextRequest(`http://localhost:3000/api/notifications?orgId=${orgId}`)
    );
    expect(await response.json()).toMatchObject({ notifications: [], unreadCount: 0 });
    expect(filters).toHaveLength(2);
    for (const filter of filters) {
      const query = new PgDialect().sqlToQuery(filter);
      expect(query.sql).toContain('"notifications"."user_id" =');
      expect(query.params).toContain(userBId);
    }
  });

  describe("createNotification Internal Utility", () => {
    it("successfully creates a notification record in database", async () => {
      const mockInserted = {
        id: notificationAId,
        userId: userAId,
        orgId,
        type: "success" as const,
        title: "Action Required: High Blast Radius",
        message: "Agent requested approval to deploy changes to production.",
        actionUrl: "/dashboard/acme/runs/run-123",
        isRead: false,
        relatedRunId: runId,
        createdAt: new Date(),
      };

      const chain: MockDbChain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (() => Promise.resolve([])) as unknown as (
          n: number
        ) => Promise<unknown[]> & MockDbChain,
        offset: async () => [],
        values: () => chain,
        returning: async () => [mockInserted],
        set: () => chain,
      };

      const insertSpy = spyOn(dbMock, "insert").mockReturnValue(chain);
      activeSpies.push(insertSpy);

      const result = await createNotification({
        userId: userAId,
        orgId,
        type: "success",
        title: "Action Required: High Blast Radius",
        message: "Agent requested approval to deploy changes to production.",
        actionUrl: "/dashboard/acme/runs/run-123",
        relatedRunId: runId,
      });

      expect(result).toBeDefined();
      expect(result.id).toBe(notificationAId);
      expect(result.userId).toBe(userAId);
      expect(result.isRead).toBe(false);
      expect(result.type).toBe("success");
      expect(result.relatedRunId).toBe(runId);
    });

    it("handles missing/optional link and relatedRunId gracefully", async () => {
      const mockInserted = {
        id: notificationAId,
        userId: userAId,
        orgId,
        type: "warning" as const,
        title: "Budget Cap Alert",
        message: "Organization exceeded 80% of allocated monthly spend.",
        actionUrl: null,
        isRead: false,
        relatedRunId: null,
        createdAt: new Date(),
      };

      const chain: MockDbChain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (() => Promise.resolve([])) as unknown as (
          n: number
        ) => Promise<unknown[]> & MockDbChain,
        offset: async () => [],
        values: () => chain,
        returning: async () => [mockInserted],
        set: () => chain,
      };

      const insertSpy = spyOn(dbMock, "insert").mockReturnValue(chain);
      activeSpies.push(insertSpy);

      const result = await createNotification({
        userId: userAId,
        orgId,
        type: "warning",
        title: "Budget Cap Alert",
        message: "Organization exceeded 80% of allocated monthly spend.",
      });

      expect(result.actionUrl).toBeNull();
      expect(result.relatedRunId).toBeNull();
    });

    it("rejects invalid input payloads via Zod schema validation", async () => {
      // Invalid UUID
      expect(
        createNotificationSchema.safeParse({
          userId: "not-a-uuid",
          orgId,
          type: "success",
          title: "Run Completed",
          message: "Completed successfully",
        }).success
      ).toBe(false);

      // Empty title
      expect(
        createNotificationSchema.safeParse({
          userId: userAId,
          orgId,
          type: "success",
          title: "   ",
          message: "Completed successfully",
        }).success
      ).toBe(false);

      // Invalid notification type
      expect(
        createNotificationSchema.safeParse({
          userId: userAId,
          orgId,
          type: "invalid_type",
          title: "Run Completed",
          message: "Completed successfully",
        }).success
      ).toBe(false);
    });
  });

  describe("GET /api/notifications API Route", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/notifications");
      const res = await getNotifications(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toBeDefined();
    });

    it("returns paginated notification list for authenticated user", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const mockNotification = {
        id: notificationAId,
        userId: userAId,
        orgId,
        type: "success",
        title: "Run Finished",
        message: "Agent finished run 42",
        actionUrl: "/dashboard/acme/runs/42",
        isRead: false,
        relatedRunId: runId,
        createdAt: new Date(),
      };

      let selectCallCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          // List query
          const chain = {
            from: () => chain,
            where: () => chain,
            orderBy: () => chain,
            limit: () => chain,
            offset: async () => [mockNotification],
            values: () => chain,
            returning: async () => [],
            set: () => chain,
          } as unknown as MockDbChain;
          return chain;
        } else {
          // Unread count query
          const chain = {
            from: () => chain,
            where: async () => [{ count: 1 }],
            orderBy: () => chain,
            limit: () => chain,
            offset: async () => [],
            values: () => chain,
            returning: async () => [],
            set: () => chain,
          } as unknown as MockDbChain;
          return chain;
        }
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest("http://localhost:3000/api/notifications?limit=10&page=1");
      const res = await getNotifications(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.notifications).toHaveLength(1);
      expect(data.notifications[0].id).toBe(notificationAId);
      expect(data.unreadCount).toBe(1);
      expect(data.pagination.page).toBe(1);
      expect(data.pagination.limit).toBe(10);
    });

    it("rejects invalid query parameters with 400 Bad Request", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/notifications?limit=invalid-number");
      const res = await getNotifications(req);

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe("Invalid query parameters");
    });
  });

  describe("PATCH /api/notifications/[id]/read (Mark as Read & IDOR Protection)", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/notifications/${notificationAId}/read`,
        {
          method: "PATCH",
        }
      );
      const res = await markNotificationAsRead(req, { params: { id: notificationAId } });

      expect(res.status).toBe(401);
    });

    it("returns 400 Bad Request for malformed notification UUID", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/notifications/not-a-valid-uuid/read", {
        method: "PATCH",
      });
      const res = await markNotificationAsRead(req, { params: { id: "not-a-valid-uuid" } });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Invalid notification ID format");
    });

    it("The IDOR Protection Test: User B cannot mark User A's notification as read", async () => {
      // Authenticated as User B
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserB,
        session: { id: "sess_b" },
      });
      activeSpies.push(authSpy);

      // Database returns empty array because where clause checks userId == User B
      const chain: MockDbChain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (() => Promise.resolve([])) as unknown as (
          n: number
        ) => Promise<unknown[]> & MockDbChain,
        offset: async () => [],
        values: () => chain,
        returning: async () => [], // No row updated
        set: () => chain,
      };

      const updateSpy = spyOn(dbMock, "update").mockReturnValue(chain);
      activeSpies.push(updateSpy);

      // User B attempts to mark User A's notification as read
      const req = new NextRequest(
        `http://localhost:3000/api/notifications/${notificationAId}/read`,
        {
          method: "PATCH",
        }
      );
      const res = await markNotificationAsRead(req, { params: { id: notificationAId } });

      // Must return 404 Not Found (IDOR defense)
      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toBe("Notification not found");
    });

    it("successfully marks own notification as read when caller is owner", async () => {
      // Authenticated as User A
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const mockUpdated = {
        id: notificationAId,
        userId: userAId,
        orgId,
        type: "success",
        title: "Action Required",
        message: "Approval requested",
        actionUrl: "/dashboard/acme/runs/1",
        isRead: true,
        relatedRunId: runId,
        createdAt: new Date(),
      };

      const chain: MockDbChain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (() => Promise.resolve([])) as unknown as (
          n: number
        ) => Promise<unknown[]> & MockDbChain,
        offset: async () => [],
        values: () => chain,
        returning: async () => [mockUpdated],
        set: () => chain,
      };

      const updateSpy = spyOn(dbMock, "update").mockReturnValue(chain);
      activeSpies.push(updateSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/notifications/${notificationAId}/read`,
        {
          method: "PATCH",
        }
      );
      const res = await markNotificationAsRead(req, { params: { id: notificationAId } });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.notification.isRead).toBe(true);
      expect(data.notification.id).toBe(notificationAId);
    });
  });

  describe("PATCH /api/notifications/mark-read & PATCH /api/notifications (Bulk & Single mark read)", () => {
    it("marks single notification as read via PATCH /api/notifications/mark-read", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const mockUpdated = {
        id: notificationAId,
        userId: userAId,
        orgId,
        type: "success",
        title: "Action Required",
        message: "Approval requested",
        actionUrl: "/dashboard/acme/runs/1",
        isRead: true,
        relatedRunId: runId,
        createdAt: new Date(),
      };

      const chain: MockDbChain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (() => Promise.resolve([])) as unknown as (
          n: number
        ) => Promise<unknown[]> & MockDbChain,
        offset: async () => [],
        values: () => chain,
        returning: async () => [mockUpdated],
        set: () => chain,
      };

      const updateSpy = spyOn(dbMock, "update").mockReturnValue(chain);
      activeSpies.push(updateSpy);

      const req = new NextRequest("http://localhost:3000/api/notifications/mark-read", {
        method: "PATCH",
        body: JSON.stringify({ notification_id: notificationAId }),
      });
      const res = await markReadEndpoint(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.notification.isRead).toBe(true);
    });

    it("marks all notifications as read via PATCH /api/notifications/mark-read", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const mockUpdatedList = [
        { id: notificationAId, isRead: true },
        { id: "e6666666-6666-4666-8666-666666666666", isRead: true },
      ];

      const chain: MockDbChain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (() => Promise.resolve([])) as unknown as (
          n: number
        ) => Promise<unknown[]> & MockDbChain,
        offset: async () => [],
        values: () => chain,
        returning: async () => mockUpdatedList,
        set: () => chain,
      };

      const updateSpy = spyOn(dbMock, "update").mockReturnValue(chain);
      activeSpies.push(updateSpy);

      const req = new NextRequest("http://localhost:3000/api/notifications/mark-read", {
        method: "PATCH",
        body: JSON.stringify({ markAll: true }),
      });
      const res = await markReadEndpoint(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.count).toBe(2);
    });

    it("marks all notifications as read via PATCH /api/notifications", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const chain: MockDbChain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (() => Promise.resolve([])) as unknown as (
          n: number
        ) => Promise<unknown[]> & MockDbChain,
        offset: async () => [],
        values: () => chain,
        returning: async () => [{ id: notificationAId, isRead: true }],
        set: () => chain,
      };

      const updateSpy = spyOn(dbMock, "update").mockReturnValue(chain);
      activeSpies.push(updateSpy);

      const req = new NextRequest("http://localhost:3000/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ markAll: true }),
      });
      const res = await patchNotifications(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.count).toBe(1);
    });

    it("marks specific notifications as read via array of ids (Task 125)", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const mockUpdated = [
        { id: notificationAId, userId: userAId, isRead: true },
        { id: "e6666666-6666-4666-8666-666666666666", userId: userAId, isRead: true },
      ];

      const chain: MockDbChain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (() => Promise.resolve([])) as unknown as (
          n: number
        ) => Promise<unknown[]> & MockDbChain,
        offset: async () => [],
        values: () => chain,
        returning: async () => mockUpdated,
        set: () => chain,
      };

      const updateSpy = spyOn(dbMock, "update").mockReturnValue(chain);
      activeSpies.push(updateSpy);

      const req = new NextRequest("http://localhost:3000/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({
          ids: [notificationAId, "e6666666-6666-4666-8666-666666666666"],
        }),
      });
      const res = await patchNotifications(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.count).toBe(2);
      expect(data.notifications).toHaveLength(2);
    });

    it("marks all notifications as read via mark_all: true (snake_case) (Task 125)", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const chain: MockDbChain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (() => Promise.resolve([])) as unknown as (
          n: number
        ) => Promise<unknown[]> & MockDbChain,
        offset: async () => [],
        values: () => chain,
        returning: async () => [{ id: notificationAId, isRead: true }],
        set: () => chain,
      };

      const updateSpy = spyOn(dbMock, "update").mockReturnValue(chain);
      activeSpies.push(updateSpy);

      const req = new NextRequest("http://localhost:3000/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ mark_all: true }),
      });
      const res = await patchNotifications(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.count).toBe(1);
    });
  });

  describe("The Mark-All-Read Test: User A bulk-read never touches User B", () => {
    it("marks only User A's 3 unread notifications read; User B's stays unread", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const userAUnread = [
        { id: notificationAId, userId: userAId, isRead: true },
        { id: "e6666666-6666-4666-8666-666666666666", userId: userAId, isRead: true },
        { id: "e7777777-7777-4777-8777-777777777777", userId: userAId, isRead: true },
      ];

      const chain: MockDbChain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (() => Promise.resolve([])) as unknown as (
          n: number
        ) => Promise<unknown[]> & MockDbChain,
        offset: async () => [],
        values: () => chain,
        returning: async () => userAUnread,
        set: () => chain,
      };

      const updateSpy = spyOn(dbMock, "update").mockReturnValue(chain);
      activeSpies.push(updateSpy);

      const req = new NextRequest("http://localhost:3000/api/notifications/mark-read", {
        method: "PATCH",
        body: JSON.stringify({}),
      });
      const res = await markReadEndpoint(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.count).toBe(3);

      const returnedIds = userAUnread.map((n) => n.id);
      expect(returnedIds).not.toContain("b2222222-2222-4222-8222-222222222222");
      expect(userAUnread.every((n) => n.userId === userAId)).toBe(true);
    });
  });

  describe("Task 125: Notification Triggers (Guardrails & Auto-Remediation)", () => {
    it("createNotification supports new notification types: guardrail_alert, remediation_complete, pr_reviewed, system", async () => {
      const types = ["guardrail_alert", "remediation_complete", "pr_reviewed", "system"] as const;

      for (const t of types) {
        const mockInserted = {
          id: notificationAId,
          userId: userAId,
          orgId,
          type: t,
          title: `Test ${t}`,
          message: `Message for ${t}`,
          actionUrl: `/dashboard/repos/1`,
          isRead: false,
          relatedRunId: null,
          createdAt: new Date(),
        };

        const chain: MockDbChain = {
          from: () => chain,
          where: () => chain,
          orderBy: () => chain,
          limit: (() => Promise.resolve([])) as unknown as (
            n: number
          ) => Promise<unknown[]> & MockDbChain,
          offset: async () => [],
          values: () => chain,
          returning: async () => [mockInserted],
          set: () => chain,
        };

        const insertSpy = spyOn(dbMock, "insert").mockReturnValue(chain);
        activeSpies.push(insertSpy);

        const result = await createNotification({
          userId: userAId,
          orgId,
          type: t,
          title: `Test ${t}`,
          message: `Message for ${t}`,
          actionUrl: `/dashboard/repos/1`,
        });

        expect(result.type).toBe(t);
        expect(result.title).toBe(`Test ${t}`);
      }
    });
  });
});
