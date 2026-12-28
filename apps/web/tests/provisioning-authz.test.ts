import { beforeEach, expect, mock, test } from "bun:test";
import * as schema from "@devorbyx/db/schema";
import { getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pg-proxy";
import { NextRequest } from "next/server";
import type { UserMembership } from "@/lib/rbac";

const orgId = "00000000-0000-4000-8000-000000000001";
const otherOrgId = "00000000-0000-4000-8000-000000000002";
const userId = "00000000-0000-4000-8000-000000000003";
const session = { user: { id: userId }, session: { id: "test-session" } };
const scimToken = "do_scim_" + "b".repeat(64);
const apiKey = "do_org_" + "c".repeat(64);
const getSession = mock(async (): Promise<typeof session | null> => null);
const getCache = mock(async (): Promise<UserMembership[] | null> => null);
const invalidateCache = mock(async (_key: string) => {});
const queries: { sql: string; params: unknown[] }[] = [];

let provisioner = false;
let apiKeyEnabled = false;
let removeMember = false;
let owner = false;

function row<T extends Parameters<typeof getTableColumns>[0]>(
  table: T,
  values: Partial<T["$inferSelect"]>
) {
  return Object.keys(getTableColumns(table)).map((key) => values[key] ?? null);
}

const db = drizzle(async (sql, params) => {
  queries.push({ sql, params });
  if (
    sql.startsWith("select") &&
    sql.includes('from "scim_tokens"') &&
    provisioner &&
    params.includes(orgId)
  ) {
    return {
      rows: [row(schema.scimTokens, { id: userId, orgId, tokenHash: hashScimToken(scimToken) })],
    };
  }
  if (sql.startsWith("select") && sql.includes('from "orgs"')) {
    return { rows: [row(schema.orgs, { id: orgId, plan: "enterprise" })] };
  }
  if (sql.startsWith("select") && sql.includes('from "org_api_keys"') && apiKeyEnabled) {
    return {
      rows: [
        row(schema.orgApiKeys, {
          id: userId,
          orgId,
          keyHash: hashApiKey(apiKey),
          scopes: ["read:guardrails"],
        }),
      ],
    };
  }
  if (sql.includes('inner join "users"') && removeMember) {
    const now = new Date().toISOString();
    return {
      rows: [
        row(schema.users, {
          id: userId,
          githubUsername: "directory_user",
          email: "directory@example.test",
          createdAt: new Date(now),
          updatedAt: new Date(now),
        }),
      ],
    };
  }
  if (sql.startsWith('delete from "org_memberships"') && removeMember) {
    return { rows: [[userId]] };
  }
  if (sql.startsWith('select "role" from "org_memberships"') && removeMember) {
    return { rows: [[owner ? "owner" : "viewer"]] };
  }
  return { rows: [] };
});

// The proxy driver captures SQL in memory and has no transaction transport.
Object.defineProperty(db, "transaction", { value: (run: (tx: typeof db) => unknown) => run(db) });
mock.module("@/db", () => ({ ...schema, db }));
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession } },
  getServerSession: getSession,
}));
mock.module("@/lib/redis-cache", () => ({ getCache, invalidateCache, setCache: async () => {} }));
mock.module("@/lib/pat", () => ({ verifyPersonalAccessToken: async () => null }));
mock.module("@/lib/audit-logger", () => ({ logAuditAction: async () => {} }));
mock.module("@/lib/ip-allowlist", () => ({
  selfLockoutError: () => null,
  invalidateOrgIpAllowlistCache: async () => {},
}));
mock.module("@/lib/rate-limit", () => ({ extractClientIp: () => null }));

const byok = await import("@/app/api/orgs/[orgId]/byok/route");
const guardrails = await import("@/app/api/orgs/[orgId]/guardrails/route");
const guardrail = await import("@/app/api/orgs/[orgId]/guardrails/[guardrailId]/route");
const guardrailLogs = await import("@/app/api/orgs/[orgId]/guardrails/logs/route");
const tokens = await import("@/app/api/orgs/[orgId]/scim/tokens/route");
const token = await import("@/app/api/orgs/[orgId]/scim/tokens/[tokenId]/route");
const ipRules = await import("@/app/api/orgs/[orgId]/security/ips/route");
const ipRule = await import("@/app/api/orgs/[orgId]/security/ips/[ruleId]/route");
const keys = await import("@/app/api/orgs/[orgId]/settings/api-keys/route");
const key = await import("@/app/api/orgs/[orgId]/settings/api-keys/[keyId]/route");
const rules = await import("@/app/api/rules/test/route");
const scimUsers = await import("@/app/api/scim/v2/[orgId]/Users/route");
const scimUser = await import("@/app/api/scim/v2/[orgId]/Users/[userId]/route");
const violations = await import("@/app/api/v1/orgs/[orgId]/guardrails/violations/route");
const actions = await import("@/app/dashboard/[slug]/settings/security/rules/actions");
const { hashScimToken } = await import("@/lib/scim");
const { hashApiKey } = await import("@/lib/api-auth");

function request(method: string, token?: string, body?: unknown) {
  return new NextRequest("http://localhost/", {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const orgContext = {
  params: Promise.resolve({
    orgId,
    guardrailId: userId,
    tokenId: userId,
    ruleId: userId,
    keyId: userId,
  }),
};
const scimContext = { params: Promise.resolve({ orgId, userId }) };

beforeEach(() => {
  getSession.mockResolvedValue(null);
  getCache.mockResolvedValue(null);
  invalidateCache.mockClear();
  queries.length = 0;
  provisioner = false;
  apiKeyEnabled = false;
  removeMember = false;
  owner = false;
});

const sessionRoutes = [
  ["BYOK", "GET", byok.GET],
  ["BYOK", "PUT", byok.PUT],
  ["BYOK", "DELETE", byok.DELETE],
  ["guardrails", "GET", guardrails.GET],
  ["guardrails", "POST", guardrails.POST],
  ["individual guardrail", "GET", guardrail.GET],
  ["individual guardrail", "PATCH", guardrail.PATCH],
  ["individual guardrail", "DELETE", guardrail.DELETE],
  ["guardrail logs", "GET", guardrailLogs.GET],
  ["SCIM tokens", "GET", tokens.GET],
  ["SCIM tokens", "POST", tokens.POST],
  ["SCIM token", "DELETE", token.DELETE],
  ["IP allowlist", "GET", ipRules.GET],
  ["IP allowlist", "POST", ipRules.POST],
  ["IP allowlist rule", "DELETE", ipRule.DELETE],
  ["API keys", "GET", keys.GET],
  ["API keys", "POST", keys.POST],
  ["API key", "DELETE", key.DELETE],
] as const;

test.each(sessionRoutes)(
  "%s %s checks session and tenant before querying data",
  async (_route, method, handler) => {
    expect((await handler(request(method), orgContext)).status).toBe(401);
    getSession.mockResolvedValue(session);
    getCache.mockResolvedValue([{ orgId: otherOrgId, role: "owner" }]);
    expect((await handler(request(method), orgContext)).status).toBe(403);
    expect(queries).toEqual([]);
  }
);

test("the regex sandbox rejects a signed-out caller", async () => {
  expect((await rules.POST(request("POST"))).status).toBe(401);
});

const ruleInput = {
  name: "Test rule",
  description: "Test description",
  regexPattern: "example",
  fileGlob: "*",
  severity: "medium",
  isActive: true,
} as const;
const ruleActions = [
  ["create", () => actions.createCustomRule("test-org", ruleInput)],
  ["update", () => actions.updateCustomRule("test-org", userId, ruleInput)],
  ["toggle", () => actions.toggleCustomRuleActive("test-org", userId, false)],
  ["delete", () => actions.deleteCustomRule("test-org", userId)],
] as const;

test.each(ruleActions)(
  "%s security rule action checks session and tenant",
  async (_name, action) => {
    expect(await action()).toMatchObject({
      ok: false,
      error: expect.stringContaining("Unauthorized"),
    });
    expect(queries).toEqual([]);
    getSession.mockResolvedValue(session);
    expect(await action()).toMatchObject({
      ok: false,
      error: expect.stringContaining("Forbidden"),
    });
    expect(queries).toHaveLength(2);
    expect(queries[1].params).toEqual([orgId, userId, 1]);
  }
);

const scimRoutes = [
  ["list", "GET", scimUsers.GET],
  ["create", "POST", scimUsers.POST],
  ["get", "GET", scimUser.GET],
  ["update", "PATCH", scimUser.PATCH],
  ["replace", "PUT", scimUser.PUT],
  ["delete", "DELETE", scimUser.DELETE],
] as const;

test.each(scimRoutes)(
  "SCIM %s %s rejects missing and unknown credentials",
  async (_name, method, handler) => {
    expect((await handler(request(method), scimContext)).status).toBe(401);
    expect(queries).toEqual([]);
    expect((await handler(request(method, scimToken), scimContext)).status).toBe(401);
    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toContain('from "scim_tokens"');
    expect(queries[0].params).toContain(orgId);
  }
);

test.each(scimRoutes.slice(2))(
  "SCIM %s %s uses only tenant-scoped user queries",
  async (_name, method, handler) => {
    provisioner = true;
    const body = method === "PATCH" ? { Operations: [] } : method === "PUT" ? {} : undefined;
    const response = await handler(request(method, scimToken, body), scimContext);
    expect(response.status).toBe(404);
    const userQueries = queries.filter(
      ({ sql }) => sql.includes('"users"') || sql.includes('"org_memberships"')
    );
    expect(userQueries.length).toBeGreaterThan(0);
    for (const query of userQueries) {
      expect(query.sql).toContain('"org_memberships"');
      expect(query.params).toContain(orgId);
      expect(query.params).toContain(userId);
    }
  }
);

test("SCIM DELETE clears cached permissions after removing a membership", async () => {
  provisioner = true;
  removeMember = true;
  expect((await scimUser.DELETE(request("DELETE", scimToken), scimContext)).status).toBe(204);
  expect(invalidateCache).toHaveBeenCalledWith(`user:${userId}:memberships`);
});

test("SCIM deprovisioning protects the sole owner", async () => {
  provisioner = true;
  owner = true;
  removeMember = true;
  expect((await scimUser.DELETE(request("DELETE", scimToken), scimContext)).status).toBe(403);
  expect(queries.some(({ sql }) => sql.startsWith('delete from "org_memberships"'))).toBe(false);
});

test("guardrail export requires a key for the requested organization", async () => {
  expect((await violations.GET(request("GET"), orgContext)).status).toBe(401);
  expect((await violations.GET(request("GET", apiKey), orgContext)).status).toBe(401);
  apiKeyEnabled = true;
  expect(
    (
      await violations.GET(request("GET", apiKey), {
        params: Promise.resolve({ orgId: otherOrgId }),
      })
    ).status
  ).toBe(404);
  expect(queries.some(({ sql }) => sql.includes('"guardrail_logs"'))).toBe(false);
});

test("SCIM inactive provisioning only looks up users in its directory", async () => {
  provisioner = true;
  const payload = { userName: "inactive@example.test", active: false };
  const response = await scimUsers.POST(request("POST", scimToken, payload), scimContext);
  expect(response.status).toBe(404);
  const directoryQueries = queries.filter(({ sql }) => sql.includes('"users"'));
  expect(directoryQueries).toHaveLength(1);
  expect(directoryQueries[0].sql).toContain('"org_memberships"');
  expect(directoryQueries[0].params).toContain(orgId);
});

test("a SCIM credential can only open its own directory", async () => {
  provisioner = true;
  const response = await scimUsers.GET(request("GET", scimToken), {
    params: Promise.resolve({ orgId: otherOrgId }),
  });
  expect(response.status).toBe(401);
  expect(queries).toHaveLength(1);
  expect(queries[0].params).toContain(otherOrgId);
});

test("SCIM GET returns the scoped member's directory representation", async () => {
  provisioner = true;
  removeMember = true;
  const response = await scimUser.GET(request("GET", scimToken), scimContext);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ id: userId, active: true });
});

const deprovisions = [
  ["POST", scimUsers.POST, { userName: "directory@example.test", active: false }, 201],
  ["PATCH", scimUser.PATCH, { Operations: [{ op: "replace", path: "active", value: false }] }, 200],
  ["PUT", scimUser.PUT, { active: false }, 200],
] as const;

test.each(deprovisions)(
  "SCIM %s deprovisioning clears cached access",
  async (method, handler, body, status) => {
    provisioner = true;
    removeMember = true;
    const response = await handler(request(method, scimToken, body), scimContext);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ id: userId, active: false });
    expect(invalidateCache).toHaveBeenCalledWith(`user:${userId}:memberships`);
  }
);
