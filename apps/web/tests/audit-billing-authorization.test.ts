import { beforeEach, describe, expect, mock, test } from "bun:test";
import * as schema from "@devorbyx/db/schema";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { NextRequest } from "next/server";
import Stripe from "stripe";

const orgId = "11111111-1111-4111-8111-111111111111";
const otherOrgId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const repoId = "44444444-4444-4444-8444-444444444444";
const issueId = "55555555-5555-4555-8555-555555555555";
const recordId = "66666666-6666-4666-8666-666666666666";
const dialect = new PgDialect();

const getSession = mock<() => Promise<{ user: { id: string }; session: object } | null>>(
  async () => null
);
const getCache = mock<() => Promise<unknown>>(async () => null);
const membershipWhere =
  mock<(_condition: SQL) => { limit: () => Promise<{ orgId: string; role: "owner" }[]> }>();
const select = mock<() => { from: (table: unknown) => unknown }>(() => {
  throw new Error("Unexpected database read");
});
const insert = mock<() => unknown>(() => {
  throw new Error("Unexpected database insert");
});
const update = mock();
const deleteRows = mock();
const logAuditAction = mock();
const signArchive = mock();
const getStripeClient = mock<() => Stripe>();
const readWebhookDelivery = mock();

mock.module("@/db", () => ({
  ...schema,
  db: {
    select: () => ({
      from: (table: unknown) =>
        table === schema.orgMemberships ? { where: membershipWhere } : select().from(table),
    }),
    insert,
    update,
    delete: deleteRows,
  },
  readDb: { select },
  MAX_AUDIT_EXPORT_DAYS: 90,
  SYSTEM_ACTOR_EMAIL: "system@example.test",
  getAuditLedger: mock(),
}));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession } } }));
mock.module("@/lib/redis-cache", () => ({
  getCache,
  setCache: mock(),
  invalidateCache: mock(),
}));
mock.module("@/lib/audit-logger", () => ({ logAuditAction }));
mock.module("@/lib/audit-archives", () => ({
  archiveKeysForRange: mock(() => ["test-key"]),
  buildArchiveDownloadUrl: signArchive,
}));
mock.module("@/lib/stripe", () => ({ getStripeClient }));
mock.module("@/lib/webhook-dedup", () => ({
  deriveWebhookDeliveryId: mock(),
  isWebhookDeliveryProcessed: readWebhookDelivery,
  recordWebhookDelivery: mock(),
  tryAcquireWebhookDelivery: mock(),
}));

const { GET: archives } = await import("@/app/api/admin/audit-archives/route");
const { GET: aiActions } = await import("@/app/api/orgs/[orgId]/ai-actions/route");
const { GET: dora } = await import("@/app/api/orgs/[orgId]/analytics/dora/route");
const { GET: quality } = await import("@/app/api/orgs/[orgId]/analytics/quality/route");
const { GET: destinations, POST: addDestination } =
  await import("@/app/api/orgs/[orgId]/audit-destinations/route");
const { PATCH: editDestination, DELETE: deleteDestination } =
  await import("@/app/api/orgs/[orgId]/audit-destinations/[destinationId]/route");
const { GET: exportAudit } = await import("@/app/api/orgs/[orgId]/audit-export/route");
const { GET: exportLogs } = await import("@/app/api/orgs/[orgId]/audit-logs/export/route");
const { GET: logs } = await import("@/app/api/orgs/[orgId]/audit-logs/route");
const { POST: checkout } = await import("@/app/api/orgs/[orgId]/billing/checkout/route");
const { POST: portal } = await import("@/app/api/orgs/[orgId]/billing/portal/route");
const { GET: budgetCaps, POST: addCap } = await import("@/app/api/orgs/[orgId]/budget-caps/route");
const { PATCH: editCap, DELETE: deleteCap } =
  await import("@/app/api/orgs/[orgId]/budget-caps/[capId]/route");
const { GET: footprint } = await import("@/app/api/orgs/[orgId]/footprint/route");
const { POST: stripeWebhook } = await import("@/app/api/webhooks/stripe/route");

const orgHandlers = [
  ["GET", "ai-actions", aiActions],
  ["GET", "analytics/dora", dora],
  ["GET", "analytics/quality", quality],
  ["GET", "audit-destinations", destinations],
  ["POST", "audit-destinations", addDestination],
  ["PATCH", `audit-destinations/${recordId}`, editDestination],
  ["DELETE", `audit-destinations/${recordId}`, deleteDestination],
  ["GET", "audit-export", exportAudit],
  ["GET", "audit-logs/export", exportLogs],
  ["GET", "audit-logs", logs],
  ["POST", "billing/checkout", checkout],
  ["POST", "billing/portal", portal],
  ["GET", "budget-caps", budgetCaps],
  ["POST", "budget-caps", addCap],
  ["PATCH", `budget-caps/${recordId}`, editCap],
  ["DELETE", `budget-caps/${recordId}`, deleteCap],
  ["GET", "footprint", footprint],
] as const;

function request(method: string, path: string, body?: object) {
  return new NextRequest(`https://example.test/api/${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const routeProps = {
  params: Promise.resolve({ orgId, destinationId: recordId, capId: recordId }),
};

function signInAsOwner(memberOrgId: string) {
  getSession.mockResolvedValue({ user: { id: userId }, session: {} });
  membershipWhere.mockImplementation((condition) => {
    const { params } = dialect.sqlToQuery(condition);
    return {
      limit: async () =>
        params[0] === userId && params[1] === memberOrgId
          ? [{ orgId: memberOrgId, role: "owner" }]
          : [],
    };
  });
}

function expectNoRouteSideEffects() {
  expect(select).not.toHaveBeenCalled();
  expect(insert).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  expect(deleteRows).not.toHaveBeenCalled();
  expect(getStripeClient).not.toHaveBeenCalled();
  expect(logAuditAction).not.toHaveBeenCalled();
}

beforeEach(() => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  getCache.mockReset();
  getCache.mockResolvedValue(null);
  membershipWhere.mockReset();
  select.mockReset();
  select.mockImplementation(() => {
    throw new Error("Unexpected database read");
  });
  insert.mockReset();
  insert.mockImplementation(() => {
    throw new Error("Unexpected database insert");
  });
  update.mockClear();
  deleteRows.mockClear();
  getStripeClient.mockReset();
  logAuditAction.mockClear();
  signArchive.mockClear();
  readWebhookDelivery.mockClear();
});

describe.each(orgHandlers)("%s /api/orgs/[orgId]/%s", (method, path, handler) => {
  test("requires an authenticated session", async () => {
    const response = await handler(request(method, `orgs/${orgId}/${path}`), routeProps);
    expect(response.status).toBe(401);
    expect(membershipWhere).not.toHaveBeenCalled();
    expectNoRouteSideEffects();
  });

  test("rejects an owner whose membership is in another organization", async () => {
    signInAsOwner(otherOrgId);
    const response = await handler(request(method, `orgs/${orgId}/${path}`), routeProps);
    expect(response.status).toBe(403);
    expect(membershipWhere).toHaveBeenCalledTimes(1);
    const [[condition]] = membershipWhere.mock.calls;
    const query = dialect.sqlToQuery(condition);
    expect(query.params).toEqual([userId, orgId]);
    expect(query.sql).toContain('"orgs"."deleted_at" is null');
    expect(getCache).not.toHaveBeenCalled();
    expectNoRouteSideEffects();
  });
});

describe("GET /api/admin/audit-archives", () => {
  const archiveRequest = () =>
    request("GET", `admin/audit-archives?org_id=${orgId}&start_date=2026-01&end_date=2026-01`);

  test("requires an authenticated session before reading privileges", async () => {
    expect((await archives(archiveRequest())).status).toBe(401);
    expectNoRouteSideEffects();
    expect(signArchive).not.toHaveBeenCalled();
  });

  test.each([orgId, otherOrgId])(
    "rejects a non-super-admin who owns org %s",
    async (memberOrgId) => {
      signInAsOwner(memberOrgId);
      select.mockReturnValueOnce({
        from: () => ({ where: () => ({ limit: async () => [{ isSuperAdmin: false }] }) }),
      });

      expect((await archives(archiveRequest())).status).toBe(403);
      expect(signArchive).not.toHaveBeenCalled();
    }
  );
});

describe("budget cap record scope", () => {
  const path = `orgs/${orgId}/budget-caps`;

  beforeEach(() => {
    signInAsOwner(orgId);
  });

  test.each([
    ["repository", { capType: "per_repo_monthly", repoId }],
    ["issue", { capType: "per_issue", issueId }],
    ["issue paired with a repository", { capType: "per_issue", issueId, repoId }],
  ])("checks %s ownership before inserting a cap", async (_scope, body) => {
    const where = mock((_condition: SQL) => ({ limit: async () => [] }));
    select.mockReturnValueOnce({
      from: () => ({
        where,
        innerJoin: () => ({ where }),
      }),
    });
    insert.mockReturnValueOnce({
      values: () => ({
        onConflictDoUpdate: () => ({ returning: async () => [{ id: recordId }] }),
      }),
    });

    const response = await addCap(request("POST", path, { ...body, capAmount: 10 }), routeProps);

    expect(response.status).toBe(404);
    expect(insert).not.toHaveBeenCalled();
    expect(logAuditAction).not.toHaveBeenCalled();
    const condition = where.mock.calls[0]?.[0];
    expect(condition).toBeDefined();
    if (!condition) throw new Error("Scope check did not query the database");
    const query = dialect.sqlToQuery(condition);
    expect(query.sql).toContain('"repos"."org_id"');
    expect(query.params).toContain(orgId);
    if ("issueId" in body) expect(query.params).toContain(issueId);
    if ("repoId" in body) expect(query.params).toContain(repoId);
  });

  test("allows an issue cap when its issue and repository match the verified scope", async () => {
    select.mockReturnValueOnce({
      from: () => ({
        innerJoin: () => ({ where: () => ({ limit: async () => [{ id: issueId }] }) }),
      }),
    });
    const values = mock(() => ({
      onConflictDoUpdate: () => ({ returning: async () => [{ id: recordId }] }),
    }));
    insert.mockReturnValueOnce({ values });

    const body = { capType: "per_issue", capAmount: 10, repoId, issueId };
    const response = await addCap(request("POST", path, body), routeProps);

    expect(response.status).toBe(201);
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ orgId, repoId, issueId }));
    expect(logAuditAction).toHaveBeenCalledTimes(1);
  });

  test("scopes both repository and issue labels in the listing query", async () => {
    const where = mock(async (_condition: SQL) => []);
    const leftJoin = mock((_table: unknown, _condition: SQL): unknown => ({ leftJoin, where }));
    select.mockReturnValueOnce({ from: () => ({ leftJoin, where }) });

    const response = await budgetCaps(request("GET", path), routeProps);

    expect(response.status).toBe(200);
    const joinConditions = leftJoin.mock.calls.map(([, condition]) =>
      dialect.sqlToQuery(condition)
    );
    expect(joinConditions.filter(({ params }) => params.includes(orgId))).toHaveLength(2);
    const condition = where.mock.calls[0]?.[0];
    if (!condition) throw new Error("Listing did not query the database");
    const filter = dialect.sqlToQuery(condition).sql;
    expect(filter).toContain('"budget_caps"."repo_id" is null');
    expect(filter).toContain('"budget_caps"."issue_id" is null');
  });
});

describe("POST /api/webhooks/stripe", () => {
  test.each(["missing signature", "wrong signing secret", "missing configured secret"])(
    "rejects a request with %s before processing the delivery",
    async (scenario) => {
      const previousSecret = process.env.STRIPE_WEBHOOK_SECRET;
      const signingSecret = "whsec_batch04_test";
      if (scenario === "missing configured secret") {
        delete process.env.STRIPE_WEBHOOK_SECRET;
      } else {
        process.env.STRIPE_WEBHOOK_SECRET = signingSecret;
      }

      try {
        const stripe = new Stripe("sk_test_batch04");
        getStripeClient.mockReturnValue(stripe);
        const body = JSON.stringify({ id: "evt_unit_test", type: "checkout.session.completed" });
        const headers = new Headers();
        if (scenario !== "missing signature") {
          const signature = await stripe.webhooks.generateTestHeaderStringAsync({
            payload: body,
            secret: scenario === "wrong signing secret" ? "whsec_other_test" : signingSecret,
          });
          headers.set("stripe-signature", signature);
        }

        const response = await stripeWebhook(
          new NextRequest("https://example.test/api/webhooks/stripe", {
            method: "POST",
            headers,
            body,
          })
        );

        expect(response.status).toBe(400);
        expect(Object.keys(await response.json())).toEqual(["error"]);
        expect(readWebhookDelivery).not.toHaveBeenCalled();
        expect(select).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
        expect(logAuditAction).not.toHaveBeenCalled();
      } finally {
        if (previousSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
        else process.env.STRIPE_WEBHOOK_SECRET = previousSecret;
      }
    }
  );
});
