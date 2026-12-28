import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { Octokit } from "@octokit/rest";
import { db } from "../src/db";
import * as github from "../src/lib/github";
import { canManageGitHubInstallation } from "../src/lib/github/installation-authority";

const userId = "a1111111-1111-1111-1111-111111111111";
const linkedGitHubId = 42;
const installationId = 123;
const personalAccount = { id: linkedGitHubId, login: "octocat", type: "User" };
const orgAccount = { id: 53, login: "octo-org", type: "Organization" };
const activeAdmin = {
  state: "active",
  role: "admin",
  user: personalAccount,
  organization: orgAccount,
};

describe("canManageGitHubInstallation", () => {
  let install: Response;
  let membership: Response;
  let calls: string[];
  let restore: Array<() => void>;

  function installation(account: typeof personalAccount | null, suspendedAt: string | null = null) {
    return Response.json({ id: installationId, account, suspended_at: suspendedAt });
  }

  beforeEach(() => {
    const accessToken = randomUUID();
    calls = [];
    install = installation(personalAccount);
    membership = Response.json(activeAdmin);
    const select = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ accountId: String(linkedGitHubId), accessToken }],
        }),
      }),
    })) as unknown as typeof db.select);
    const app = spyOn(github, "getAppOctokit").mockReturnValue(new Octokit());
    const mockFetch = async (...[input, init]: Parameters<typeof fetch>) => {
      const url = String(input);
      calls.push(url);
      if (url === `https://api.github.com/app/installations/${installationId}`)
        return install.clone();
      if (url === `https://api.github.com/user/memberships/orgs/${orgAccount.login}`) {
        if (new Headers(init?.headers).get("authorization") !== `token ${accessToken}`) {
          return Response.json({ message: "Unauthorized" }, { status: 401 });
        }
        return membership.clone();
      }
      throw new Error("Unexpected GitHub request");
    };
    const http = spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(mockFetch, { preconnect: () => undefined })
    );
    restore = [select, app, http].map((spy) => () => spy.mockRestore());
  });

  afterEach(() => restore.forEach((cleanup) => cleanup()));

  function hasAuthority() {
    return canManageGitHubInstallation(userId, String(installationId));
  }

  it("allows the linked GitHub account's personal installation", async () => {
    expect(await hasAuthority()).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("denies a personal installation owned by a different GitHub account", async () => {
    install = installation({ ...personalAccount, id: 99 });
    expect(await hasAuthority()).toBe(false);
  });

  it("allows the linked GitHub account when its membership proves active org admin authority", async () => {
    install = installation(orgAccount);
    expect(await hasAuthority()).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it.each([
    ["non-admin", { ...activeAdmin, role: "member" }],
    ["pending admin", { ...activeAdmin, state: "pending" }],
    ["unlinked admin", { ...activeAdmin, user: { ...personalAccount, id: 99 } }],
    ["admin of a different org", { ...activeAdmin, organization: { ...orgAccount, id: 99 } }],
  ])("denies %s membership", async (_name, data) => {
    install = installation(orgAccount);
    membership = Response.json(data);
    expect(await hasAuthority()).toBe(false);
  });

  it("denies a suspended installation", async () => {
    install = installation(personalAccount, "2026-01-01T00:00:00Z");
    expect(await hasAuthority()).toBe(false);
  });

  it("denies an installation with no account", async () => {
    install = installation(null);
    expect(await hasAuthority()).toBe(false);
  });

  it("denies a missing installation", async () => {
    install = Response.json({ message: "Not Found" }, { status: 404 });
    expect(await hasAuthority()).toBe(false);
  });

  it("denies authority if GitHub cannot verify org membership", async () => {
    install = installation(orgAccount);
    membership = Response.json({ message: "Unavailable" }, { status: 503 });
    expect(await hasAuthority()).toBe(false);
  });
});
