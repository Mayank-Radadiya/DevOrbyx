import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { db, type OrgRole } from "../src/db";
import { auth } from "../src/lib/auth";
import { GET as start } from "../src/app/api/github/install-state/route";
import { GET as setup } from "../src/app/api/github/setup/route";
import { GET as callback } from "../src/app/api/github/callback/route";
import * as authority from "../src/lib/github/installation-authority";
import * as sync from "../src/lib/github/sync";
import { mockGitHubStateStore } from "./helpers/github-state";
import { mockUnclaimedInstallationTransaction } from "./helpers/github-database";

const authApi = auth.api as unknown as { getSession: () => Promise<unknown> };
const userId = "a1111111-1111-1111-1111-111111111111";
const orgId = "b1111111-1111-1111-1111-111111111111";
const otherOrgId = "c1111111-1111-1111-1111-111111111111";
const startPath = "http://localhost/api/github/install-state";

describe("GitHub installation state issuance", () => {
  let stateStore: ReturnType<typeof mockGitHubStateStore>;
  let session: ReturnType<typeof spyOn<typeof authApi, "getSession">>;
  let role: OrgRole;
  let restore: Array<() => void>;

  beforeEach(() => {
    stateStore = mockGitHubStateStore();
    role = "owner";
    session = spyOn(authApi, "getSession").mockResolvedValue({ user: { id: userId } });
    const select = spyOn(db, "select").mockImplementation(((fields?: Record<string, unknown>) => ({
      from: () => ({
        where: () => ({
          limit: async () => (fields?.role ? [{ orgId, role }] : [{ id: orgId, slug: "acme" }]),
        }),
      }),
    })) as unknown as typeof db.select);
    const update = spyOn(db, "update").mockImplementation((() => ({
      set: () => ({ where: () => ({ returning: async () => [{ id: orgId }] }) }),
    })) as unknown as typeof db.update);
    const transaction = mockUnclaimedInstallationTransaction();
    const manage = spyOn(authority, "canManageGitHubInstallation").mockResolvedValue(true);
    const syncSpy = spyOn(sync, "syncRepositories").mockResolvedValue({
      success: true,
      syncedCount: 0,
      repos: [],
    });
    restore = [session, select, update, transaction, manage, syncSpy].map(
      (spy) => () => spy.mockRestore()
    );
  });

  afterEach(() => {
    stateStore.mockRestore();
    restore.forEach((cleanup) => cleanup());
  });

  async function begin(query = `orgId=${orgId}`) {
    return start(new NextRequest(`${startPath}?${query}`));
  }

  async function setupUrl() {
    const response = await begin(`orgId=${orgId}&onboarding=1`);
    expect(response.status).toBe(307);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const destination = new URL(response.headers.get("location") ?? startPath);
    expect(destination.origin).toBe("https://github.com");
    expect(destination.pathname).toMatch(/^\/apps\/[^/]+\/installations\/new$/);
    const state = destination.searchParams.get("state") ?? "";
    const secret = process.env.GITHUB_INSTALL_STATE_SECRET ?? "";
    const { payload } = await jwtVerify(state, new TextEncoder().encode(secret));
    expect(payload).toMatchObject({ userId, orgId, action: "onboarding" });
    expect(payload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(payload.exp).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 600);
    return `http://localhost/api/github/setup?installation_id=123&state=${state}`;
  }

  it("issues state to an owner and consumes it across both GitHub return endpoints", async () => {
    const url = await setupUrl();
    const result = await setup(new NextRequest(url));
    expect(result.status).toBe(307);
    expect(result.headers.get("location")).toBe(
      `http://localhost/onboarding?step=3&orgId=${orgId}`
    );
    const replay = await callback(new NextRequest(url.replace("/setup?", "/callback?")));
    expect(replay.status).toBe(403);
  });

  it("rejects unauthenticated callers and maintainers before storing a nonce", async () => {
    session.mockResolvedValueOnce(null);
    expect((await begin()).status).toBe(401);
    role = "maintainer";
    expect((await begin()).status).toBe(403);
    expect(stateStore.set).not.toHaveBeenCalled();
  });

  it("rejects missing or ambiguous org context and declines another org", async () => {
    expect((await begin("")).status).toBe(400);
    expect((await begin(`orgId=${orgId}&orgId=${otherOrgId}`)).status).toBe(400);
    expect((await begin(`orgId=${otherOrgId}`)).status).toBe(403);
    expect(stateStore.set).not.toHaveBeenCalled();
  });

  it("rejects ambiguous callback state before consuming either nonce", async () => {
    const url = await setupUrl();
    const otherState = await stateStore.state(userId, otherOrgId);
    expect((await setup(new NextRequest(`${url}&state=${otherState}`))).status).toBe(400);
    expect(stateStore.del).not.toHaveBeenCalled();
  });

  it("fails closed when the signing secret is absent", async () => {
    delete process.env.GITHUB_INSTALL_STATE_SECRET;
    expect((await begin()).status).toBe(503);
    expect(stateStore.set).not.toHaveBeenCalled();
  });

  it("fails closed when Redis is unavailable while issuing or consuming state", async () => {
    const url = await setupUrl();
    stateStore.set.mockRejectedValueOnce(new Error("Redis unavailable"));
    expect((await begin()).status).toBe(503);

    stateStore.del.mockRejectedValueOnce(new Error("Redis unavailable"));
    const result = await setup(new NextRequest(url));
    expect(result.status).toBe(503);
    expect(result.headers.get("location")).toBeNull();
    expect(db.transaction).not.toHaveBeenCalled();
  });
});
