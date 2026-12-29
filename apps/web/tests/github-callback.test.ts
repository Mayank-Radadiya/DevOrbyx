import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { NextRequest } from "next/server";
import {
  GET as githubCallbackGet,
  POST as githubCallbackPost,
} from "../src/app/api/github/callback/route";
import { orgMemberships, orgs, orgUsage, db, type OrgRole } from "../src/db";
import { auth } from "../src/lib/auth";
import * as authority from "../src/lib/github/installation-authority";
import { resetRateLimitStore } from "../src/lib/rate-limit";
import { mockGitHubStateStore } from "./helpers/github-state";

const authApi = auth.api as unknown as { getSession: () => Promise<unknown> };
const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testInstallationId = "98765432";
const requestUrl = "http://localhost:3000/api/github/callback";
const dialect = new PgDialect();

describe("GitHub App Installation Callback Handler", () => {
  let stateStore: ReturnType<typeof mockGitHubStateStore>;
  let authoritySpy: ReturnType<typeof spyOn<typeof authority, "canManageGitHubInstallation">>;
  let sessionSpy: ReturnType<typeof spyOn<typeof authApi, "getSession">>;
  let transaction: ReturnType<typeof spyOn<typeof db, "transaction">>;
  let restore: Array<() => void>;
  let role: OrgRole | null;
  let orgSlug: string | null;
  let existingInstallation: string | null;
  let slugTaken: boolean;
  const inserts = new Map<object, Record<string, unknown>>();
  const save = mock((condition: SQL, installationId: string) => {
    const query = dialect.sqlToQuery(condition);
    if (
      existingInstallation &&
      query.sql.includes('"orgs"."github_installation_id" is null') &&
      !query.params.includes(existingInstallation)
    ) {
      return [];
    }
    existingInstallation = installationId;
    return [{ id: testOrgId }];
  });

  beforeEach(() => {
    resetRateLimitStore();
    stateStore = mockGitHubStateStore();
    role = "owner";
    orgSlug = "acme-corp";
    existingInstallation = null;
    slugTaken = false;
    inserts.clear();
    save.mockClear();

    sessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: { id: testUserId, name: "octodev", email: "octodev@example.com" },
      session: { id: "github-callback-session" },
    });
    authoritySpy = spyOn(authority, "canManageGitHubInstallation").mockResolvedValue(true);
    const selectSpy = spyOn(db, "select").mockImplementation(((
      fields?: Record<string, unknown>
    ) => ({
      from: () => ({
        where: () => ({
          limit: async () =>
            fields?.role
              ? role
                ? [{ orgId: testOrgId, role }]
                : []
              : orgSlug
                ? [{ id: testOrgId, slug: orgSlug }]
                : [],
        }),
      }),
    })) as unknown as typeof db.select);

    type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
    transaction = spyOn(db, "transaction").mockImplementation(async (run) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: (condition: SQL) => ({
              limit: async () => {
                const { params } = dialect.sqlToQuery(condition);
                return slugTaken && params[0] === "octodev" ? [{ id: randomUUID() }] : [];
              },
            }),
          }),
        }),
        update: () => ({
          set: ({ githubInstallationId }: { githubInstallationId: string }) => ({
            where: (condition: SQL) => ({
              returning: async () => save(condition, githubInstallationId),
            }),
          }),
        }),
        insert: (table: object) => ({
          values: (values: Record<string, unknown>) => {
            inserts.set(table, values);
            return { returning: async () => [values] };
          },
        }),
      };
      return run(tx as unknown as Transaction);
    });

    restore = [sessionSpy, authoritySpy, selectSpy, transaction].map(
      (spy) => () => spy.mockRestore()
    );
  });

  afterEach(() => {
    stateStore.mockRestore();
    restore.forEach((cleanup) => cleanup());
  });

  async function linkRequest({ cancelled = false, expiration = 600 } = {}) {
    const params = new URLSearchParams({
      state: await stateStore.state(testUserId, testOrgId, { expiresIn: expiration }),
    });
    if (!cancelled) params.set("installation_id", testInstallationId);
    return new NextRequest(`${requestUrl}?${params}`);
  }

  async function provisioningState(userId = testUserId) {
    return stateStore.state(userId, testOrgId, {
      action: "provision",
      installationId: testInstallationId,
    });
  }

  function confirm(state?: string) {
    const body = new URLSearchParams(state ? { state } : {});
    return githubCallbackPost(new NextRequest(requestUrl, { method: "POST", body }));
  }

  describe("Authentication Enforcement", () => {
    it("redirects to sign-in with a local callback path and its query", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce(null);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/callback?installation_id=${testInstallationId}&state=${testOrgId}`
        );
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(307);
        const location = new URL(res.headers.get("location") ?? "", req.url);
        expect(location.pathname).toBe("/sign-in");
        expect(location.searchParams.get("callbackUrl")).toBe(
          `/api/github/callback?installation_id=${testInstallationId}&state=${testOrgId}`
        );
      } finally {
        getSessionSpy.mockRestore();
      }
    });
  });

  it.each([null, "contributor", "maintainer"] as const)(
    "rejects a caller with local role %s even when they administer the GitHub installation",
    async (callerRole) => {
      role = callerRole;
      expect((await githubCallbackGet(await linkRequest())).status).toBe(403);
      expect(transaction).not.toHaveBeenCalled();
    }
  );

  it("limits linking and Marketplace provisioning together before consuming install state", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await confirm()).status).toBe(403);
    }
    const request = await linkRequest();
    const blocked = await githubCallbackGet(request);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    expect((await confirm(await provisioningState())).status).toBe(429);
    expect(transaction).not.toHaveBeenCalled();
    resetRateLimitStore();
    expect((await githubCallbackGet(request)).status).toBe(307);
  });

  it("requires GitHub installation authority before changing an org binding", async () => {
    authoritySpy.mockResolvedValue(false);
    expect((await githubCallbackGet(await linkRequest())).status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([testOrgId, "not-a-token"])("rejects invalid state (%s)", async (state) => {
    const response = await githubCallbackGet(
      new NextRequest(`${requestUrl}?installation_id=${testInstallationId}&state=${state}`)
    );
    expect(response.status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects expired state", async () => {
    expect((await githubCallbackGet(await linkRequest({ expiration: -10 }))).status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("returns 404 if the selected org no longer exists", async () => {
    orgSlug = null;
    expect((await githubCallbackGet(await linkRequest())).status).toBe(404);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("returns to the appropriate page on cancellation", async () => {
    const generic = await githubCallbackGet(new NextRequest(requestUrl));
    expect(generic.headers.get("location")).toBe(
      "http://localhost:3000/dashboard?error=installation_cancelled"
    );

    const scoped = await githubCallbackGet(await linkRequest({ cancelled: true }));
    expect(scoped.headers.get("location")).toBe(
      "http://localhost:3000/dashboard/acme-corp/settings?error=installation_cancelled"
    );

    role = null;
    const privateOrg = await githubCallbackGet(await linkRequest({ cancelled: true }));
    expect(privateOrg.headers.get("location")).toBe(
      "http://localhost:3000/dashboard?error=installation_cancelled"
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("links the installation to an owner's org and ignores an external next URL", async () => {
    const url = new URL((await linkRequest()).url);
    url.searchParams.set("next", "https://example.invalid/");
    const response = await githubCallbackGet(new NextRequest(url));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/dashboard/acme-corp/repos/connect?tab=available"
    );
    expect(existingInstallation).toBe(testInstallationId);
  });

  it("returns 409 for a replacement and allows a new signed request after clearing", async () => {
    existingInstallation = "111";
    expect((await githubCallbackGet(await linkRequest())).status).toBe(409);
    expect(existingInstallation).toBe("111");

    existingInstallation = null;
    expect((await githubCallbackGet(await linkRequest())).status).toBe(307);
    expect<string | null>(existingInstallation).toBe(testInstallationId);
  });

  it("sends stateless Marketplace installs to confirmation without a database write", async () => {
    const response = await githubCallbackGet(
      new NextRequest(`${requestUrl}?installation_id=${testInstallationId}`)
    );
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      `http://localhost:3000/dashboard/github/install?installation_id=${testInstallationId}`
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("requires an authenticated confirmation with a provision intent bound to the caller", async () => {
    expect((await confirm()).status).toBe(403);
    expect((await confirm(await stateStore.state(testUserId, testOrgId))).status).toBe(403);
    expect((await confirm(await provisioningState(randomUUID()))).status).toBe(403);
    sessionSpy.mockResolvedValueOnce(null);
    expect((await confirm(await provisioningState())).status).toBe(401);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rechecks GitHub authority at Marketplace confirmation", async () => {
    authoritySpy.mockResolvedValue(false);
    expect((await confirm(await provisioningState())).status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("only provisions once with the confirmed GitHub installation and owner", async () => {
    const state = await provisioningState();
    const response = await confirm(state);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/dashboard/octodev/welcome"
    );
    expect(inserts.get(orgs)).toMatchObject({
      id: testOrgId,
      name: "octodev's Org",
      slug: "octodev",
      githubInstallationId: testInstallationId,
    });
    expect(inserts.get(orgMemberships)).toEqual({
      orgId: testOrgId,
      userId: testUserId,
      role: "owner",
    });
    expect(inserts.get(orgUsage)).toMatchObject({ orgId: testOrgId });
    expect((await confirm(state)).status).toBe(403);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("provisions with a distinct slug when the default slug is already taken", async () => {
    slugTaken = true;
    const response = await confirm(await provisioningState());
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toMatch(/\/dashboard\/octodev-[a-f0-9]{8}\/welcome$/);
  });
});
