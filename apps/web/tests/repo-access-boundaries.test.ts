import { afterEach, beforeEach, describe, expect, it, spyOn, mock } from "bun:test";
import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { db, orgApiKeys, orgMemberships, orgs, repos, type OrgRole } from "@/db";
import { auth } from "@/lib/auth";
import * as cache from "@/lib/redis-cache";
import * as gitops from "@/lib/github/config-pr";
import * as github from "@/lib/github";
import * as resolver from "@/lib/github/installation-resolver";
import * as audit from "@/lib/audit-logger";
import * as model from "@/app/api/orgs/[orgId]/repos/[repoId]/model-config/route";
import * as repository from "@/app/api/orgs/[orgId]/repos/[repoId]/route";
import * as secrets from "@/app/api/orgs/[orgId]/repos/[repoId]/secrets/route";
import * as blast from "@/app/api/orgs/[orgId]/repos/[repoId]/settings/blast-radius/route";
import { POST as orgConfig } from "@/app/api/orgs/[orgId]/repos/[repoId]/settings/config/route";
import { DELETE as deleteZone } from "@/app/api/orgs/[orgId]/repos/[repoId]/settings/no-go-zones/[zoneId]/route";
import * as zones from "@/app/api/orgs/[orgId]/repos/[repoId]/settings/no-go-zones/route";
import { PUT as testing } from "@/app/api/orgs/[orgId]/repos/[repoId]/settings/testing/route";
import { PATCH as sponsor } from "@/app/api/orgs/[orgId]/repos/[repoId]/sponsorship/route";
import { GET as available } from "@/app/api/orgs/[orgId]/repos/available/route";
import * as repoList from "@/app/api/orgs/[orgId]/repos/route";
import { POST as config } from "@/app/api/repos/[repoId]/settings/config/route";
import { POST as sync } from "@/app/api/v1/orgs/[orgId]/repos/[repoId]/sync/route";
import { GET as apiList } from "@/app/api/v1/orgs/[orgId]/repos/route";
import { POST as scan } from "@/app/api/v1/scan/local/route";

const orgId = "b1111111-1111-4111-8111-111111111111";
const otherOrgId = "b2222222-2222-4222-8222-222222222222";
const repoId = "c1111111-1111-4111-8111-111111111111";
const zoneId = "d1111111-1111-4111-8111-111111111111";
const userId = "a1111111-1111-4111-8111-111111111111";
const key = "do_org_fixture";
const authApi = auth.api as unknown as { getSession: () => Promise<unknown> };
const session = { user: { id: userId }, session: { userId } };
const params = { params: Promise.resolve({ orgId, repoId, zoneId }) };
const records = new Map<unknown, unknown[]>();
const pgDialect = new PgDialect();
let sponsorshipMemberships: { orgId: string; userId: string; role: OrgRole }[];
let sponsorshipOrgs: { id: string; deletedAt: Date | null }[];
const repoRead = mock(() => records.get(repos) ?? []);
const insert = mock(() => {
  throw new Error("Unexpected insert");
});
const update = mock(() => {
  throw new Error("Unexpected update");
});
const remove = mock(() => {
  throw new Error("Unexpected delete");
});
const openConfigPr = mock(async () => ({ prUrl: "", prNumber: 1, branch: "fixture" }));
type Handler = (req: NextRequest, context: typeof params) => Promise<Response>;

function request(method: string, body?: unknown, bearer?: string) {
  return new NextRequest("http://localhost/api/test", {
    method,
    headers: {
      "content-type": "application/json",
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function signIn(...organizations: string[]) {
  spyOn(authApi, "getSession").mockResolvedValue(session);
  records.set(
    orgMemberships,
    organizations.map((id) => ({ orgId: id, role: "maintainer" }))
  );
}

function stubSponsorshipWrite() {
  const set = mock((_values: { isSponsored: boolean; sponsorOrgId: string | null }) => ({
    where: (condition: SQL) => ({
      returning: async () => {
        expect(pgDialect.sqlToQuery(condition)).toMatchObject({
          sql: '("repos"."id" = $1 and "repos"."org_id" = $2)',
          params: [repoId, orgId],
        });
        return [{ id: repoId }];
      },
    }),
  }));
  spyOn(db, "update").mockImplementation((() => ({ set })) as never);
  return set;
}

beforeEach(() => {
  records.clear();
  sponsorshipMemberships = [];
  sponsorshipOrgs = [];
  repoRead.mockClear();
  insert.mockClear();
  update.mockClear();
  remove.mockClear();
  openConfigPr.mockClear();
  spyOn(authApi, "getSession").mockResolvedValue(null);
  spyOn(cache, "getCache").mockResolvedValue(null);
  spyOn(cache, "setCache").mockImplementation(async () => {});
  spyOn(db, "select").mockImplementation((() => ({
    from: (table: unknown) => ({
      where: () => ({
        limit: async () => (table === repos ? repoRead() : (records.get(table) ?? [])),
      }),
      innerJoin: (joinedTable: unknown, joinCondition: SQL) => ({
        where: (condition: SQL) => ({
          limit: async () => {
            expect(table).toBe(orgMemberships);
            expect(joinedTable).toBe(orgs);
            expect(pgDialect.sqlToQuery(joinCondition).sql).toBe(
              '"org_memberships"."org_id" = "orgs"."id"'
            );
            const { sql, params: values } = pgDialect.sqlToQuery(condition);
            expect(sql).toContain('"orgs"."deleted_at" is null');
            expect(sql).toContain('"org_memberships"."user_id" = $1');
            expect(sql).toContain('"org_memberships"."org_id" = $2');
            expect(sql).toContain('"org_memberships"."role" = $3');
            const [actor, payingOrg, role] = values;
            return sponsorshipMemberships.filter(
              (membership) =>
                membership.userId === actor &&
                membership.orgId === payingOrg &&
                membership.role === role &&
                sponsorshipOrgs.some((org) => org.id === membership.orgId && org.deletedAt === null)
            );
          },
        }),
      }),
    }),
  })) as never);
  spyOn(db, "insert").mockImplementation(insert);
  spyOn(db, "update").mockImplementation(update);
  spyOn(db, "delete").mockImplementation(remove);
  spyOn(gitops, "createConfigPullRequest").mockImplementation(openConfigPr);
  spyOn(audit, "logAuditAction").mockResolvedValue({ success: true });
});

afterEach(() => mock.restore());

describe("Repository API access boundaries", () => {
  const sessionRoutes: [string, string, Handler, unknown?][] = [
    ["model config", "GET", model.GET],
    ["model config", "PUT", model.PUT],
    ["repository", "DELETE", repository.DELETE],
    ["repository", "PATCH", repository.PATCH],
    ["secret findings", "GET", secrets.GET],
    ["secret findings", "PATCH", secrets.PATCH],
    ["blast radius", "GET", blast.GET],
    ["blast radius", "PUT", blast.PUT],
    ["org GitOps config", "POST", orgConfig],
    ["no-go zone", "DELETE", deleteZone],
    ["no-go zones", "GET", zones.GET],
    ["no-go zones", "POST", zones.POST],
    ["testing", "PUT", testing],
    ["sponsorship", "PATCH", sponsor],
    ["available repositories", "GET", available],
    ["org repositories", "GET", repoList.GET],
    ["org repositories", "POST", repoList.POST],
    ["GitOps config", "POST", config],
    ["local scan", "POST", scan, { orgId, files: [] }],
  ];

  for (const [name, method, handler, body] of sessionRoutes) {
    it(`${method} ${name} rejects an unsigned request`, async () => {
      const res = await handler(request(method, body), params);
      expect(res.status).toBe(401);
      expect(db.select).not.toHaveBeenCalled();
    });

    it(`${method} ${name} rejects a member of an unrelated organization`, async () => {
      signIn(otherOrgId);
      records.set(repos, [{ id: repoId, orgId }]);

      const res = await handler(request(method, body), params);
      expect([403, 404]).toContain(res.status);
      expect(insert).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(openConfigPr).not.toHaveBeenCalled();
    });
  }

  const keyRoutes: [string, string, Handler][] = [
    ["repositories", "GET", apiList],
    ["repository sync", "POST", sync],
  ];

  for (const [name, method, handler] of keyRoutes) {
    it(`${method} ${name} requires an org API key`, async () => {
      const res = await handler(request(method), params);
      expect(res.status).toBe(401);
      expect(db.select).not.toHaveBeenCalled();
    });

    it(`${method} ${name} rejects a key owned by an unrelated organization`, async () => {
      records.set(orgApiKeys, [
        {
          id: "key-fixture",
          orgId: otherOrgId,
          keyHash: createHash("sha256").update(key).digest("hex"),
          scopes: ["read:repos", "write:repos"],
        },
      ]);
      spyOn(db, "update").mockImplementation((() => ({
        set: () => ({ where: async () => [] }),
      })) as never);

      const res = await handler(request(method, undefined, key), params);
      expect(res.status).toBe(404);
      expect(repoRead).not.toHaveBeenCalled();
    });
  }

  it("rejects a malformed explicit organization without falling back to the repository", async () => {
    signIn(orgId);
    records.set(repos, [{ id: repoId, orgId }]);

    const res = await model.GET(request("GET"), {
      params: Promise.resolve({ orgId: "invalid", repoId }),
    });
    expect(res.status).toBe(403);
    expect(repoRead).not.toHaveBeenCalled();
  });

  it("checks repository ownership before writing model settings", async () => {
    signIn(orgId);
    const res = await model.PUT(
      request("PUT", { provider: "openai", modelName: "gpt-4o" }),
      params
    );

    expect(res.status).toBe(404);
    expect(repoRead).toHaveBeenCalledTimes(1);
    expect(insert).not.toHaveBeenCalled();
  });

  it("checks the route's organization before delegating GitOps creation", async () => {
    signIn(orgId, otherOrgId);
    records.set(repos, [{ id: repoId, orgId: otherOrgId }]);
    const res = await orgConfig(request("POST", { no_go_zones: ["fixtures/**"] }), params);

    expect(res.status).toBe(404);
    expect(openConfigPr).not.toHaveBeenCalled();
  });

  it("uses the same response for absent and inaccessible GitOps repositories", async () => {
    signIn(otherOrgId);
    const absent = await config(request("POST"), params);
    records.set(repos, [{ id: repoId, orgId }]);
    const inaccessible = await config(request("POST"), params);

    expect(inaccessible.status).toBe(absent.status);
    expect(await inaccessible.json()).toEqual(await absent.json());
  });

  it("requires sponsor authorization before changing billing on a repository", async () => {
    signIn(orgId);
    records.set(repos, [{ id: repoId, orgId }]);
    sponsorshipOrgs = [{ id: otherOrgId, deletedAt: null }];

    const res = await sponsor(
      request("PATCH", { isSponsored: true, sponsorOrgId: otherOrgId }),
      params
    );
    expect(res.status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  it("allows a repo maintainer who owns the active paying organization to set external sponsorship", async () => {
    signIn(orgId);
    sponsorshipMemberships = [{ orgId: otherOrgId, userId, role: "owner" }];
    sponsorshipOrgs = [{ id: otherOrgId, deletedAt: null }];
    const set = stubSponsorshipWrite();

    const res = await sponsor(
      request("PATCH", { isSponsored: true, sponsorOrgId: otherOrgId }),
      params
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      isSponsored: true,
      sponsorOrgId: otherOrgId,
    });
    expect(set).toHaveBeenCalledWith({ isSponsored: true, sponsorOrgId: otherOrgId });
  });

  it.each(["maintainer", "contributor", "viewer"] as const)(
    "rejects sponsorship by a paying organization %s",
    async (role) => {
      signIn(orgId, otherOrgId);
      sponsorshipMemberships = [{ orgId: otherOrgId, userId, role }];
      sponsorshipOrgs = [{ id: otherOrgId, deletedAt: null }];

      const res = await sponsor(
        request("PATCH", { isSponsored: true, sponsorOrgId: otherOrgId }),
        params
      );

      expect(res.status).toBe(403);
      expect(update).not.toHaveBeenCalled();
    }
  );

  it("rejects sponsorship even by the owner of a soft-deleted paying organization", async () => {
    signIn(orgId);
    sponsorshipMemberships = [{ orgId: otherOrgId, userId, role: "owner" }];
    sponsorshipOrgs = [{ id: otherOrgId, deletedAt: new Date("2026-01-01") }];

    const res = await sponsor(
      request("PATCH", { isSponsored: true, sponsorOrgId: otherOrgId }),
      params
    );

    expect(res.status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  it("requires repository organization maintainer access even for the paying owner", async () => {
    signIn(otherOrgId);
    sponsorshipMemberships = [{ orgId: otherOrgId, userId, role: "owner" }];
    sponsorshipOrgs = [{ id: otherOrgId, deletedAt: null }];

    const res = await sponsor(
      request("PATCH", { isSponsored: true, sponsorOrgId: otherOrgId }),
      params
    );

    expect(res.status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  it.each([undefined, orgId])(
    "allows repository organization maintainers to self-sponsor with sponsorOrgId %s",
    async (sponsorOrgId) => {
      signIn(orgId);
      const set = stubSponsorshipWrite();

      const res = await sponsor(request("PATCH", { isSponsored: true, sponsorOrgId }), params);

      expect(res.status).toBe(200);
      expect(set).toHaveBeenCalledWith({ isSponsored: true, sponsorOrgId: orgId });
    }
  );

  it("requires an explicit GitHub installation binding for repository discovery", async () => {
    signIn(orgId);
    const resolve = spyOn(resolver, "resolveActiveInstallation").mockResolvedValue(null);
    const octokit = spyOn(github, "getInstallationOctokit").mockImplementation(() => {
      throw new Error("Unexpected GitHub client");
    });
    records.set(orgs, [{ id: orgId, githubInstallationId: null }]);

    const res = await available(request("GET"), params);
    expect(res.status).toBe(400);
    expect(resolve).not.toHaveBeenCalled();
    expect(octokit).not.toHaveBeenCalled();
  });
});
