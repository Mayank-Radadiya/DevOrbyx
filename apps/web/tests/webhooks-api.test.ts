import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  GET as listWebhooks,
  POST as createWebhookPost,
} from "../src/app/api/orgs/[orgId]/webhooks/route";
import { DELETE as deleteWebhookDelete } from "../src/app/api/orgs/[orgId]/webhooks/[webhookId]/route";
import { auth } from "../src/lib/auth";
import * as auditLoggerModule from "../src/lib/audit-logger";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testWebhookId = "e1111111-1111-1111-1111-111111111111";

const mockAuthUser = {
  id: testUserId,
  email: "owner@devorbit.com",
  name: "org-owner",
  avatarUrl: "https://github.com/owner.png",
  githubId: "11111111",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_webhooks_test_123",
  userId: testUserId,
  token: "valid_webhooks_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Webhooks-Tester/1.0",
};

function createSelectMock(userRole: string | null, customQueryHandler?: () => unknown) {
  return spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
    // RBAC role lookup from getUserOrgRole
    if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(userRole ? [{ orgId: testOrgId, role: userRole }] : []),
          }),
        }),
      };
    }
    if (customQueryHandler) {
      return customQueryHandler();
    }
    return {
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([]),
          orderBy: () => Promise.resolve([]),
        }),
      }),
    };
  }) as never);
}

// Imported after helper declarations to keep the mock helpers colocated
import { db } from "../src/db";
const dbClient = db as unknown as {
  select: (...args: unknown[]) => unknown;
  insert: (table?: unknown) => unknown;
  delete: (table?: unknown) => unknown;
};

describe("Outbound Webhooks CRUD API Routes (/api/orgs/[orgId]/webhooks)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let insertSpy: ReturnType<typeof spyOn> | null = null;
  let selectSpy: ReturnType<typeof spyOn> | null = null;
  let deleteSpy: ReturnType<typeof spyOn> | null = null;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    insertSpy = spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({
      success: true,
      id: "audit-entry-uuid",
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    insertSpy?.mockRestore();
    selectSpy?.mockRestore();
    deleteSpy?.mockRestore();
    insertSpy = null;
    selectSpy = null;
    deleteSpy = null;
  });

  describe("GET /api/orgs/[orgId]/webhooks", () => {
    it("returns 403 Forbidden for contributors (maintainer role required)", async () => {
      selectSpy = createSelectMock("contributor");

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/webhooks`);
      const res = await listWebhooks(req, { params: Promise.resolve({ orgId: testOrgId }) });

      expect(res.status).toBe(403);
    });

    it("returns 200 OK with webhooks and never leaks the signing secret", async () => {
      selectSpy = createSelectMock("maintainer", () => ({
        from: () => ({
          where: () => ({
            orderBy: () =>
              Promise.resolve([
                {
                  id: testWebhookId,
                  orgId: testOrgId,
                  url: "https://hooks.example.com/devorbit",
                  secret: "super-secret-hmac-value",
                  events: ["guardrail.violation"],
                  isActive: true,
                  createdAt: new Date("2026-01-01"),
                },
              ]),
          }),
        }),
      }));

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/webhooks`);
      const res = await listWebhooks(req, { params: Promise.resolve({ orgId: testOrgId }) });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBe(1);
      expect(data[0].url).toBe("https://hooks.example.com/devorbit");
      expect(data[0].secret).toBeUndefined();
      expect(JSON.stringify(data)).not.toContain("super-secret-hmac-value");
    });
  });

  describe("POST /api/orgs/[orgId]/webhooks", () => {
    it("returns 403 Forbidden for contributors", async () => {
      selectSpy = createSelectMock("contributor");

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/webhooks`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: "https://hooks.example.com/devorbit",
          events: ["guardrail.violation"],
        }),
      });
      const res = await createWebhookPost(req, { params: Promise.resolve({ orgId: testOrgId }) });

      expect(res.status).toBe(403);
    });

    it("returns 400 for SSRF-targeting URLs like localhost or private IPs", async () => {
      selectSpy = createSelectMock("owner");

      for (const badUrl of [
        "http://localhost:9000/hook",
        "http://127.0.0.1/hook",
        "http://169.254.169.254/latest/meta-data/",
        "not-a-url",
      ]) {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/webhooks`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url: badUrl, events: ["guardrail.violation"] }),
        });
        const res = await createWebhookPost(req, { params: Promise.resolve({ orgId: testOrgId }) });
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toBe("Validation failed");
      }
    });

    it("returns 400 when no event types are selected", async () => {
      selectSpy = createSelectMock("owner");

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/webhooks`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: "https://hooks.example.com/devorbit",
          events: [],
        }),
      });
      const res = await createWebhookPost(req, { params: Promise.resolve({ orgId: testOrgId }) });

      expect(res.status).toBe(400);
    });

    it("creates a webhook and returns the secret exactly once", async () => {
      selectSpy = createSelectMock("owner");
      let insertedValues: Record<string, any> | null = null;
      const dbInsertSpy = spyOn(dbClient, "insert").mockImplementation((() => ({
        values: (vals: Record<string, any>) => ({
          returning: async () => {
            insertedValues = vals;
            return [
              {
                id: testWebhookId,
                orgId: testOrgId,
                ...vals,
                createdAt: new Date(),
              },
            ];
          },
        }),
      })) as never);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/webhooks`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            url: "https://hooks.slack.com/services/T000/B000/XYZ",
            events: ["pr_review.completed", "guardrail.violation"],
          }),
        });
        const res = await createWebhookPost(req, { params: Promise.resolve({ orgId: testOrgId }) });

        expect(res.status).toBe(201);
        const data = await res.json();

        // Secret is generated, hex-encoded, 256-bit / 64 hex chars, and present in creation response
        expect(typeof data.secret).toBe("string");
        expect(data.secret).toMatch(/^[0-9a-f]{48,64}$/);
        expect((insertedValues as Record<string, unknown> | null)?.secret).toBe(data.secret);
        expect(data.events).toEqual(["pr_review.completed", "guardrail.violation"]);
        // Audit log recorded
        expect(insertSpy).toHaveBeenCalled();
      } finally {
        dbInsertSpy.mockRestore();
      }
    });

    it("creates a webhook with endpoint_url and wildcard event type", async () => {
      selectSpy = createSelectMock("owner");
      let _insertedValues: unknown = null;
      const dbInsertSpy = spyOn(dbClient, "insert").mockImplementation(((table?: unknown) => {
        void table;
        return {
          values: (vals: unknown) => {
            _insertedValues = vals;
            return {
              returning: () =>
                Promise.resolve([
                  {
                    id: testWebhookId,
                    orgId: testOrgId,
                    url: "https://api.external-ci.com/hooks/devorbit",
                    secret: "generated-secret-64-chars-long-0123456789abcdef0123456789abcdef0123",
                    events: ["*"],
                    isActive: true,
                    createdAt: new Date("2026-02-01"),
                  },
                ]),
            };
          },
        };
      }) as unknown as (typeof dbClient)["insert"]);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/webhooks`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            endpoint_url: "https://api.external-ci.com/hooks/devorbit",
            events: ["*"],
          }),
        });
        const res = await createWebhookPost(req, { params: Promise.resolve({ orgId: testOrgId }) });

        expect(res.status).toBe(201);
        const data = await res.json();
        expect(data.url).toBe("https://api.external-ci.com/hooks/devorbit");
        expect(data.events).toEqual(["*"]);
        expect(data.secret).toBeDefined();
      } finally {
        dbInsertSpy.mockRestore();
      }
    });
  });

  describe("DELETE /api/orgs/[orgId]/webhooks/[webhookId]", () => {
    it("returns 400 for malformed webhook IDs", async () => {
      selectSpy = createSelectMock("owner");

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/webhooks/not-a-uuid`,
        { method: "DELETE" }
      );
      const res = await deleteWebhookDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, webhookId: "not-a-uuid" }),
      });

      expect(res.status).toBe(400);
    });

    it("returns 404 when the webhook belongs to another organization", async () => {
      selectSpy = createSelectMock("owner", () => ({
        from: () => ({
          where: () => ({ limit: () => Promise.resolve([]) }),
        }),
      }));

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/webhooks/${testWebhookId}`,
        { method: "DELETE" }
      );
      const res = await deleteWebhookDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, webhookId: testWebhookId }),
      });

      expect(res.status).toBe(404);
    });

    it("deletes the webhook, its deliveries, and records an audit log", async () => {
      selectSpy = createSelectMock("owner", () => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ id: testWebhookId, url: "https://x.example.com/h" }]),
          }),
        }),
      }));

      const deletedTables: unknown[] = [];
      const dbDeleteSpy = spyOn(dbClient, "delete").mockImplementation(((table?: unknown) => {
        deletedTables.push(table);
        return { where: () => Promise.resolve() };
      }) as never);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/webhooks/${testWebhookId}`,
          { method: "DELETE" }
        );
        const res = await deleteWebhookDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, webhookId: testWebhookId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);
        // Deliveries + webhook both deleted
        expect(deletedTables.length).toBe(2);
        expect(insertSpy).toHaveBeenCalled();
      } finally {
        dbDeleteSpy.mockRestore();
      }
    });
  });
});
