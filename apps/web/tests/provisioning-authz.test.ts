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
const otherScimToken = "do_scim_" + "d".repeat(64);
const apiKey = "do_org_" + "c".repeat(64);
const getSession = mock(async (): Promise<typeof session | null> => null);
const getCache = mock(async (): Promise<UserMembership[] | null> => null);
const invalidateCache = mock(async (_key: string) => {});
const queries: { sql: string; params: unknown[] }[] = [];

let provisioner = false;
let otherProvisioner = false;
let apiKeyEnabled = false;
let removeMember = false;
let owner = false;
let deletedOrg = false;
let existingAccount = false;
let pendingInvite: { orgId: string; expiresAt: Date } | undefined;
let deactivatedIn: string | undefined;
const directoryEmail = "directory@example.test";

function directoryUser() {
  return row(schema.users, {
    id: userId,
    githubUsername: "directory_user",
    email: directoryEmail,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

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
    ((provisioner && params.includes(orgId) && params.includes(hashScimToken(scimToken))) ||
      (otherProvisioner &&
        params.includes(otherOrgId) &&
        params.includes(hashScimToken(otherScimToken))))
  ) {
    const tokenOrgId = params.includes(orgId) ? orgId : otherOrgId;
    return {
      rows: [
        row(schema.scimTokens, {
          id: userId,
          orgId: tokenOrgId,
          tokenHash: hashScimToken(tokenOrgId === orgId ? scimToken : otherScimToken),
        }),
      ],
    };
  }
  if (sql.startsWith('select "org_id", "role" from "org_memberships"')) {
    return { rows: [] };
  }
  if (sql.startsWith("select") && sql.includes('from "orgs"')) {
    if (deletedOrg && sql.includes('"orgs"."deleted_at" is null')) return { rows: [] };
    const id = params.includes(otherOrgId) ? otherOrgId : orgId;
    return {
      rows: [
        sql.startsWith('select "id" from')
          ? [id]
          : row(schema.orgs, { id, plan: "enterprise", deletedAt: deletedOrg ? new Date() : null }),
      ],
    };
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
  if (sql.includes('from "guardrail_logs"')) {
    return { rows: sql.startsWith("select count(") ? [[1]] : [] };
  }
  if (sql.includes('from "org_invites"') && pendingInvite) {
    const matches =
      params.includes(pendingInvite.orgId) &&
      params.includes(directoryEmail) &&
      (!sql.includes('"expires_at" >') || pendingInvite.expiresAt > new Date());
    return { rows: matches ? [[userId]] : [] };
  }
  if (sql.includes('from "users"') && existingAccount && params.includes(directoryEmail)) {
    return { rows: [directoryUser()] };
  }
  if (sql.includes('from "org_memberships"') && removeMember && params.includes(orgId)) {
    if (sql.includes('inner join "users"')) return { rows: [directoryUser()] };
    if (sql.startsWith('select "role"')) return { rows: [[owner ? "owner" : "viewer"]] };
    if (sql.startsWith('select "id"') && !params.includes("owner")) {
      return { rows: [[userId]] };
    }
  }
  if (
    sql.startsWith("select") &&
    sql.includes('from "scim_deactivated_members"') &&
    deactivatedIn &&
    params.includes(deactivatedIn) &&
    params.includes(userId)
  ) {
    return { rows: [directoryUser()] };
  }
  if (sql.startsWith('insert into "scim_deactivated_members"') && params.includes(userId)) {
    deactivatedIn = params.includes(orgId) ? orgId : otherOrgId;
  }
  if (sql.startsWith('insert into "org_memberships"') && params.includes(orgId)) {
    removeMember = true;
  }
  if (sql.startsWith('delete from "scim_deactivated_members"') && params.includes(deactivatedIn)) {
    deactivatedIn = undefined;
  }
  if (sql.startsWith('delete from "org_memberships"') && removeMember) {
    removeMember = false;
    return { rows: [[userId]] };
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
  otherProvisioner = false;
  apiKeyEnabled = false;
  removeMember = false;
  owner = false;
  deletedOrg = false;
  existingAccount = false;
  pendingInvite = undefined;
  deactivatedIn = undefined;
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
    expect(queries).toEqual([]);
    getSession.mockResolvedValue(session);
    getCache.mockResolvedValue([{ orgId: otherOrgId, role: "owner" }]);
    expect((await handler(request(method), orgContext)).status).toBe(403);
    expect(queries).toEqual([
      {
        sql: expect.stringMatching(/^select "org_id", "role" from "org_memberships" where /),
        params: [userId, orgId, 1],
      },
    ]);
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
      expect(query.sql).toMatch(/"(org_memberships|scim_deactivated_members)"/);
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

test("guardrail exports stop during the organization's purge grace period", async () => {
  apiKeyEnabled = true;
  expect((await violations.GET(request("GET", apiKey), orgContext)).status).toBe(200);
  queries.length = 0;

  deletedOrg = true;
  const response = await violations.GET(request("GET", apiKey), orgContext);
  expect([403, 404]).toContain(response.status);
  const invalidQuery = new NextRequest("http://localhost/?limit=invalid", {
    headers: { authorization: `Bearer ${apiKey}` },
  });
  expect([403, 404]).toContain((await violations.GET(invalidQuery, orgContext)).status);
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

const activatePatch = { Operations: [{ op: "replace", path: "active", value: true }] };

test.each([
  ["PATCH", scimUser.PATCH, activatePatch],
  ["PUT", scimUser.PUT, { active: true }],
] as const)(
  "SCIM %s reactivates a deactivated user by old ID in the same org",
  async (method, handler, body) => {
    provisioner = true;
    otherProvisioner = true;
    removeMember = true;

    expect(
      (
        await scimUser.PATCH(
          request("PATCH", scimToken, {
            Operations: [{ op: "replace", path: "active", value: false }],
          }),
          scimContext
        )
      ).status
    ).toBe(200);
    expect((await scimUser.GET(request("GET", scimToken), scimContext)).status).toBe(404);
    expect(
      (
        await handler(request(method, otherScimToken, body), {
          params: Promise.resolve({ orgId: otherOrgId, userId }),
        })
      ).status
    ).toBe(404);
    expect(
      (await scimUser.PATCH(request("PATCH", scimToken, { Operations: [] }), scimContext)).status
    ).toBe(404);

    invalidateCache.mockClear();
    const response = await handler(request(method, scimToken, body), scimContext);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: userId, active: true });
    expect(invalidateCache).toHaveBeenCalledWith(`user:${userId}:memberships`);
    expect(
      queries.find(({ sql }) => sql.startsWith('insert into "org_memberships"'))?.params.slice(0, 3)
    ).toEqual([orgId, userId, "viewer"]);

    // An ordinary membership removal after reactivation must not leave a reusable SCIM record.
    removeMember = false;
    expect((await handler(request(method, scimToken, body), scimContext)).status).toBe(404);
  }
);

test.each([
  ["no invite", undefined],
  ["an expired invite", { orgId, expiresAt: new Date(0) }],
  ["another org's invite", { orgId: otherOrgId, expiresAt: new Date("2099-01-01") }],
] as const)("SCIM POST denies unverified account linking with %s", async (_label, invite) => {
  provisioner = true;
  existingAccount = true;
  pendingInvite = invite;

  const response = await scimUsers.POST(
    request("POST", scimToken, { userName: directoryEmail }),
    scimContext
  );
  expect([400, 403]).toContain(response.status);
  expect(await response.text()).not.toContain(userId);
  expect(removeMember).toBe(false);
});

test("SCIM POST links an existing account with an unexpired invite in this org", async () => {
  provisioner = true;
  existingAccount = true;
  pendingInvite = { orgId, expiresAt: new Date("2099-01-01") };

  const response = await scimUsers.POST(
    request("POST", scimToken, { userName: directoryEmail.toUpperCase() }),
    scimContext
  );
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ id: userId, active: true });
  expect(removeMember).toBe(true);
});

test("SCIM POST remains idempotent for an account already in the directory", async () => {
  provisioner = true;
  existingAccount = true;
  removeMember = true;

  const response = await scimUsers.POST(
    request("POST", scimToken, { userName: directoryEmail }),
    scimContext
  );
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ id: userId, active: true });
  expect(queries.some(({ sql }) => sql.startsWith('insert into "org_memberships"'))).toBe(false);
});

test.each([
  [orgId, 201],
  [otherOrgId, 403],
] as const)(
  "SCIM POST checks whether the domain was verified for org %s",
  async (approvedOrgId, expectedStatus) => {
    provisioner = true;
    existingAccount = true;
    const previous = process.env.SSO_VERIFIED_DOMAINS;
    process.env.SSO_VERIFIED_DOMAINS = JSON.stringify({ "example.test": approvedOrgId });
    try {
      const response = await scimUsers.POST(
        request("POST", scimToken, { userName: directoryEmail }),
        scimContext
      );
      expect(response.status).toBe(expectedStatus);
      expect(removeMember).toBe(expectedStatus === 201);
    } finally {
      if (previous === undefined) delete process.env.SSO_VERIFIED_DOMAINS;
      else process.env.SSO_VERIFIED_DOMAINS = previous;
    }
  }
);
