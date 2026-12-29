import { afterEach, beforeEach, expect, it, mock, spyOn } from "bun:test";
import { drizzle } from "drizzle-orm/pg-proxy";
import { db } from "@/db";
import { getUserMemberships, getUserOrgRole } from "@/lib/rbac";
import * as redisCache from "@/lib/redis-cache";
import { findActiveConnectionByDomain } from "@/lib/sso/connections";

const USER_ID = "a1111111-1111-4111-8111-111111111111";
const ORG_ID = "b1111111-1111-4111-8111-111111111111";
const DOMAIN = "sample.example";

// Drizzle renders the real PostgreSQL query and hands it to an in-memory transport.
const executeQuery = mock(async (_sql: string, _params: unknown[]) => ({ rows: [] }));
const reader = drizzle(executeQuery);
const spies: Array<{ mockRestore(): void }> = [];

beforeEach(() => {
  executeQuery.mockClear();
  spies.push(spyOn(db, "select").mockImplementation(reader.select.bind(reader)));
});

afterEach(() => {
  while (spies.length) spies.pop()?.mockRestore();
});

it("renders a parenthesized active-org check for a fresh role lookup", async () => {
  await getUserOrgRole(USER_ID, ORG_ID);

  expect(executeQuery).toHaveBeenCalledTimes(1);
  expect(executeQuery.mock.calls[0]?.slice(0, 2)).toEqual([
    'select "org_id", "role" from "org_memberships" where ' +
      '("org_memberships"."user_id" = $1 and "org_memberships"."org_id" = $2 and ' +
      'exists (select 1 from "orgs" where ("orgs"."id" = "org_memberships"."org_id" and ' +
      '"orgs"."deleted_at" is null))) limit $3',
    [USER_ID, ORG_ID, 1],
  ]);
});

it("renders the same active-org check for an uncached membership list", async () => {
  spies.push(spyOn(redisCache, "getCache").mockResolvedValue(null));
  spies.push(spyOn(redisCache, "setCache").mockResolvedValue(undefined));

  await getUserMemberships(USER_ID);

  expect(executeQuery).toHaveBeenCalledTimes(1);
  expect(executeQuery.mock.calls[0]?.slice(0, 2)).toEqual([
    'select "org_id", "role" from "org_memberships" where ("org_memberships"."user_id" = $1 and ' +
      'exists (select 1 from "orgs" where ("orgs"."id" = "org_memberships"."org_id" and ' +
      '"orgs"."deleted_at" is null))) limit $2',
    [USER_ID, 500],
  ]);
});

it("renders a parenthesized active-org check for SSO domain discovery", async () => {
  const originalDomains = process.env.SSO_VERIFIED_DOMAINS;
  process.env.SSO_VERIFIED_DOMAINS = JSON.stringify({ [DOMAIN]: ORG_ID });
  try {
    await findActiveConnectionByDomain(DOMAIN);
  } finally {
    if (originalDomains === undefined) delete process.env.SSO_VERIFIED_DOMAINS;
    else process.env.SSO_VERIFIED_DOMAINS = originalDomains;
  }

  expect(executeQuery).toHaveBeenCalledTimes(1);
  expect(executeQuery.mock.calls[0]?.slice(0, 2)).toEqual([
    'select "id", "org_id", "tenant", "product", "provider", "metadata_url", "metadata_xml", ' +
      '"client_id", "client_secret", "enforce_sso", "status", "created_at" from "sso_connections" ' +
      'where ("sso_connections"."org_id" = $1 and "sso_connections"."tenant" = $2 and ' +
      '"sso_connections"."product" = $3 and "sso_connections"."status" = $4 and ' +
      'exists (select 1 from "orgs" where ("orgs"."id" = "sso_connections"."org_id" and ' +
      '"orgs"."deleted_at" is null))) limit $5',
    [ORG_ID, DOMAIN, "devorbit", "active", 1],
  ]);
});
