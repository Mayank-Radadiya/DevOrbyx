import { afterEach, describe, expect, it, mock } from "bun:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { NextRequest } from "next/server";
import * as schema from "@devorbyx/db/schema";
import { getInternalApiSecret } from "@/lib/internal-auth";

const orgId = "11111111-1111-4111-8111-111111111111";
const otherOrgId = "22222222-2222-4222-8222-222222222222";
const webhookId = "33333333-3333-4333-8333-333333333333";
const userId = "44444444-4444-4444-8444-444444444444";
const webhook = {
  id: webhookId,
  orgId,
  url: "https://receiver.example.com/webhook",
  events: ["secret.leaked"],
  isActive: true,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  secret: "fixture-webhook-signing-secret",
};

type SessionFixture = {
  user: { id: string };
  session: { userId: string };
};
const getSession = mock(async (): Promise<SessionFixture | null> => null);
const getMemberships = mock((): { orgId: string; role: schema.OrgRole }[] => []);
const dialect = new PgDialect();
const orderBy = mock(async () => [webhook]);
const selectWebhookRows = mock(() => ({ where: () => ({ orderBy }) }));
const select = () => ({
  from: (table: unknown) => {
    if (table !== schema.orgMemberships) return selectWebhookRows();

    return {
      where: (condition: SQL) => ({
        limit: async () => {
          const [requestedUserId, requestedOrgId] = dialect.sqlToQuery(condition).params;
          if (requestedUserId !== userId) return [];
          return getMemberships().filter((membership) => membership.orgId === requestedOrgId);
        },
      }),
    };
  },
});
const insert = mock(() => {
  throw new Error("Unexpected insert");
});
const deleteRows = mock(() => {
  throw new Error("Unexpected delete");
});
const dispatchWebhookEvent = mock(async () => ({ matched: 0, delivered: 0, failed: 0 }));

mock.module("@/db", () => ({ ...schema, db: { select, insert, delete: deleteRows } }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession } } }));
mock.module("@/lib/redis-cache", () => ({
  getCache: mock(async () => null),
  invalidateCache: mock(),
  setCache: mock(),
}));
mock.module("@/lib/audit-logger", () => ({ logAuditAction: mock() }));
mock.module("@/lib/webhooks/dispatch", () => ({ dispatchWebhookEvent }));

const { POST: dispatch } = await import("@/app/api/internal/webhooks/dispatch/route");
const { GET: deliveries } =
  await import("@/app/api/orgs/[orgId]/webhooks/[webhookId]/deliveries/route");
const { DELETE: remove } = await import("@/app/api/orgs/[orgId]/webhooks/[webhookId]/route");
const { GET: list, POST: create } = await import("@/app/api/orgs/[orgId]/webhooks/route");

const orgRoutes = [
  ["GET webhooks", "GET", "", list],
  ["POST webhooks", "POST", "", create],
  ["DELETE webhook", "DELETE", `/${webhookId}`, remove],
  ["GET deliveries", "GET", `/${webhookId}/deliveries`, deliveries],
] as const;

function orgRequest(method: string, suffix: string) {
  const body =
    method === "POST" ? JSON.stringify({ url: webhook.url, events: webhook.events }) : undefined;
  return new NextRequest(`http://localhost/api/orgs/${orgId}/webhooks${suffix}`, {
    method,
    body,
  });
}

describe("Outbound webhook organization routes", () => {
  const context = { params: Promise.resolve({ orgId, webhookId }) };

  afterEach(() => {
    getSession.mockClear();
    getMemberships.mockClear();
    selectWebhookRows.mockClear();
    insert.mockClear();
    deleteRows.mockClear();
  });

  function expectNoWebhookQueries() {
    expect(selectWebhookRows).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(deleteRows).not.toHaveBeenCalled();
  }

  for (const [name, method, suffix, handler] of orgRoutes) {
    it(`${name} refuses a signed-out caller`, async () => {
      const response = await handler(orgRequest(method, suffix), context);

      expect(response.status).toBe(401);
      expect(getMemberships).not.toHaveBeenCalled();
      expectNoWebhookQueries();
    });

    it(`${name} refuses an owner from another organization`, async () => {
      getSession.mockResolvedValueOnce({ user: { id: userId }, session: { userId } });
      getMemberships.mockReturnValueOnce([{ orgId: otherOrgId, role: "owner" }]);

      const response = await handler(orgRequest(method, suffix), context);

      expect(response.status).toBe(403);
      expectNoWebhookQueries();
    });

    it(`${name} refuses a contributor in the organization`, async () => {
      getSession.mockResolvedValueOnce({ user: { id: userId }, session: { userId } });
      getMemberships.mockReturnValueOnce([{ orgId, role: "contributor" }]);

      const response = await handler(orgRequest(method, suffix), context);

      expect(response.status).toBe(403);
      expectNoWebhookQueries();
    });
  }

  it("omits the signing secret when a maintainer lists webhooks", async () => {
    getSession.mockResolvedValueOnce({ user: { id: userId }, session: { userId } });
    getMemberships.mockReturnValueOnce([{ orgId, role: "maintainer" }]);

    const response = await list(orgRequest("GET", ""), context);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      {
        id: webhookId,
        orgId,
        url: webhook.url,
        events: webhook.events,
        isActive: true,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
  });
});

describe("Internal webhook dispatch authorization", () => {
  const originalSecret = process.env.INTERNAL_API_SECRET;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.INTERNAL_API_SECRET;
    else process.env.INTERNAL_API_SECRET = originalSecret;
    dispatchWebhookEvent.mockClear();
  });

  function dispatchRequest(secret?: string) {
    return new NextRequest("http://localhost/api/internal/webhooks/dispatch", {
      method: "POST",
      headers: secret ? { "X-Internal-Secret": secret } : {},
      body: JSON.stringify({ orgId, eventType: "secret.leaked", payload: {} }),
    });
  }

  it.each([undefined, "wrong-worker-secret"])(
    "refuses a missing or invalid secret (%s)",
    async (secret) => {
      process.env.INTERNAL_API_SECRET = "valid-worker-secret";

      const response = await dispatch(dispatchRequest(secret));

      expect(response.status).toBe(401);
      expect(dispatchWebhookEvent).not.toHaveBeenCalled();
    }
  );

  it("fails closed when the worker secret is unconfigured", async () => {
    delete process.env.INTERNAL_API_SECRET;

    expect(getInternalApiSecret()).toBeUndefined();
    const response = await dispatch(dispatchRequest("valid-worker-secret"));

    expect(response.status).toBe(401);
    expect(dispatchWebhookEvent).not.toHaveBeenCalled();
  });

  it("accepts the configured worker secret", async () => {
    process.env.INTERNAL_API_SECRET = "valid-worker-secret";

    const response = await dispatch(dispatchRequest("valid-worker-secret"));

    expect(response.status).toBe(200);
    expect(dispatchWebhookEvent).toHaveBeenCalledWith({
      orgId,
      eventType: "secret.leaked",
      payload: {},
    });
  });
});
