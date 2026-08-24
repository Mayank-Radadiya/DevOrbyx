import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as listDeliveries } from "../src/app/api/orgs/[orgId]/webhooks/[webhookId]/deliveries/route";
import { auth } from "../src/lib/auth";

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
  id: "sess_deliveries_test_123",
  userId: testUserId,
  token: "valid_deliveries_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Deliveries-Tester/1.0",
};

// Imported after helper declarations to keep the mock helpers colocated
import { db } from "../src/db";
const dbClient = db as unknown as {
  select: (...args: unknown[]) => unknown;
};

describe("Webhook Delivery Logs API Route (/api/orgs/[orgId]/webhooks/[webhookId]/deliveries)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn> | null = null;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    selectSpy?.mockRestore();
    selectSpy = null;
  });

  it("returns 403 Forbidden for contributors (maintainer role required)", async () => {
    selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
      if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ orgId: testOrgId, role: "contributor" }]),
            }),
          }),
        };
      }
      return {
        from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }),
      };
    }) as never);

    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/webhooks/${testWebhookId}/deliveries`
    );
    const res = await listDeliveries(req, {
      params: Promise.resolve({ orgId: testOrgId, webhookId: testWebhookId }),
    });

    expect(res.status).toBe(403);
  });

  it("returns 400 for malformed webhook IDs", async () => {
    selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
      if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ orgId: testOrgId, role: "owner" }]),
            }),
          }),
        };
      }
      return {
        from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }),
      };
    }) as never);

    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/webhooks/not-a-uuid/deliveries`
    );
    const res = await listDeliveries(req, {
      params: Promise.resolve({ orgId: testOrgId, webhookId: "not-a-uuid" }),
    });

    expect(res.status).toBe(400);
  });

  it("returns 404 when the webhook belongs to another organization", async () => {
    let call = 0;
    selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
      if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ orgId: testOrgId, role: "owner" }]),
            }),
          }),
        };
      }
      call += 1;
      // First non-role select is the tenant-isolation existence check
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(call === 1 ? [] : []),
          }),
        }),
      };
    }) as never);

    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/webhooks/${testWebhookId}/deliveries`
    );
    const res = await listDeliveries(req, {
      params: Promise.resolve({ orgId: testOrgId, webhookId: testWebhookId }),
    });

    expect(res.status).toBe(404);
  });

  it("returns delivery entries newest first with serializable payloads", async () => {
    let call = 0;
    selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
      if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ orgId: testOrgId, role: "owner" }]),
            }),
          }),
        };
      }
      call += 1;
      if (call === 1) {
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ id: testWebhookId }]),
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () =>
                Promise.resolve([
                  {
                    id: "d2222222-2222-2222-2222-222222222222",
                    webhookId: testWebhookId,
                    eventType: "guardrail.violation",
                    statusCode: 500,
                    success: false,
                    payload: { violation: "hardcoded-credential", prNumber: 42 },
                    responseBody: "Internal Server Error",
                    createdAt: new Date("2026-02-01T10:00:00Z"),
                  },
                  {
                    id: "d3333333-3333-3333-3333-333333333333",
                    webhookId: testWebhookId,
                    eventType: "pr_review.completed",
                    statusCode: 200,
                    success: true,
                    payload: { prNumber: 41 },
                    responseBody: null,
                    createdAt: new Date("2026-02-01T09:00:00Z"),
                  },
                ]),
            }),
          }),
        }),
      };
    }) as never);

    const req = new NextRequest(
      `http://localhost:3000/api/orgs/${testOrgId}/webhooks/${testWebhookId}/deliveries`
    );
    const res = await listDeliveries(req, {
      params: Promise.resolve({ orgId: testOrgId, webhookId: testWebhookId }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.deliveries)).toBe(true);
    expect(data.deliveries.length).toBe(2);

    // Newest first
    expect(data.deliveries[0].eventType).toBe("guardrail.violation");
    expect(data.deliveries[0].statusCode).toBe(500);
    expect(data.deliveries[0].success).toBe(false);
    expect(data.deliveries[0].payload).toEqual({ violation: "hardcoded-credential", prNumber: 42 });
    expect(data.deliveries[0].responseBody).toBe("Internal Server Error");

    // createdAt serialized to ISO string
    expect(typeof data.deliveries[0].createdAt).toBe("string");
    expect(data.deliveries[0].createdAt).toBe("2026-02-01T10:00:00.000Z");

    expect(data.deliveries[1].eventType).toBe("pr_review.completed");
    expect(data.deliveries[1].statusCode).toBe(200);
    expect(data.deliveries[1].responseBody).toBeNull();

    // Signing secret must never appear in delivery logs
    expect(JSON.stringify(data)).not.toContain("secret");
  });
});
