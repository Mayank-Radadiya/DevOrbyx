import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { DrizzleQueryError, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { NextRequest } from "next/server";
import { GET as callback, POST as confirm } from "../src/app/api/github/callback/route";
import { GET as setup } from "../src/app/api/github/setup/route";
import { db } from "../src/db";
import { auth } from "../src/lib/auth";
import * as github from "../src/lib/github";
import * as authority from "../src/lib/github/installation-authority";
import { resolveActiveInstallation } from "../src/lib/github/installation-resolver";
import * as sync from "../src/lib/github/sync";
import { mockGitHubStateStore } from "./helpers/github-state";

const userId = "a1111111-1111-1111-1111-111111111111";
const installationId = "12345678";
const targetOrg = {
  id: "b1111111-1111-1111-1111-111111111111",
  name: "Target Team",
  slug: "target-team",
  deletedAt: null,
};
const otherOrg = {
  id: "c1111111-1111-1111-1111-111111111111",
  name: "Private Team",
  slug: "private-team",
  deletedAt: new Date(),
};
const dialect = new PgDialect();

let stateStore: ReturnType<typeof mockGitHubStateStore>;
const callbackRequest = async () =>
  callback(
    new NextRequest(
      `http://localhost/api/github/callback?installation_id=${installationId}&state=${await stateStore.state(userId, targetOrg.id)}`
    )
  );
const setupRequest = async () =>
  setup(
    new NextRequest(
      `http://localhost/api/github/setup?installation_id=${installationId}&state=${await stateStore.state(userId, targetOrg.id)}`
    )
  );
const marketplaceRequest = async () =>
  confirm(
    new NextRequest("http://localhost/api/github/callback", {
      method: "POST",
      body: new URLSearchParams({
        state: await stateStore.state(userId, crypto.randomUUID(), {
          action: "provision",
          installationId,
        }),
      }),
    })
  );
const recoverInstallation = () =>
  resolveActiveInstallation({
    orgId: targetOrg.id,
    orgSlug: targetOrg.slug,
    orgName: targetOrg.name,
  });

async function expectPrivateConflict(response: Response): Promise<void> {
  expect(response.status).toBe(409);
  expect(response.headers.get("location")).toBeNull();
  const body = await response.text();
  for (const value of [otherOrg.id, otherOrg.name, otherOrg.slug]) {
    expect(body).not.toContain(value);
  }
}

describe("GitHub installation binding", () => {
  let boundOrg: typeof targetOrg | typeof otherOrg | undefined;
  const write = mock(async () => undefined);
  const syncRepos = mock(async () => ({ success: true, syncedCount: 0, repos: [] }));
  const appOctokit = {
    rest: {
      apps: {
        getOrgInstallation: async () => ({
          data: { id: Number(installationId), suspended_at: null },
        }),
      },
    },
  };
  let restore: Array<() => void>;

  beforeEach(() => {
    stateStore = mockGitHubStateStore();
    boundOrg = undefined;
    write.mockClear();
    syncRepos.mockClear();

    const authApi = auth.api as unknown as { getSession: () => Promise<unknown> };
    const session = spyOn(authApi, "getSession").mockResolvedValue({
      user: { id: userId, name: "octocat", email: "octocat@example.com" },
      session: { id: "github-binding-session" },
    });
    const manage = spyOn(authority, "canManageGitHubInstallation").mockResolvedValue(true);
    const syncSpy = spyOn(sync, "syncRepositories").mockImplementation(syncRepos);
    const octokitSpy = spyOn(github, "getAppOctokit").mockReturnValue(
      appOctokit as unknown as ReturnType<typeof github.getAppOctokit>
    );
    const dbClient = db as unknown as {
      select: (fields?: Record<string, unknown>) => unknown;
      update: () => unknown;
      transaction: (callback: (tx: object) => Promise<unknown>) => Promise<unknown>;
    };
    const select = spyOn(dbClient, "select").mockImplementation((fields) => ({
      from: () => ({
        where: () => ({
          limit: async () =>
            fields?.role ? [{ orgId: targetOrg.id, role: "owner" }] : [targetOrg],
        }),
      }),
    }));
    const update = () => ({
      set: () => ({
        where: () => ({
          returning: async () => {
            await write();
            return [{ id: targetOrg.id }];
          },
        }),
      }),
    });
    const updateSpy = spyOn(dbClient, "update").mockImplementation(update);
    const tx = {
      select: () => ({
        from: () => ({
          where: (condition: SQL) => ({
            limit: async () => {
              const { params } = dialect.sqlToQuery(condition);
              return boundOrg && params[0] === installationId ? [boundOrg] : [];
            },
          }),
        }),
      }),
      update,
      insert: () => ({
        values: (values: unknown) => ({
          returning: async () => {
            await write();
            return [{ ...targetOrg, ...(values as object) }];
          },
        }),
      }),
    };
    const transaction = spyOn(dbClient, "transaction").mockImplementation(async (run) => run(tx));
    restore = [session, manage, syncSpy, octokitSpy, select, updateSpy, transaction].map(
      (spy) => () => spy.mockRestore()
    );
  });

  afterEach(() => {
    stateStore.mockRestore();
    restore.forEach((cleanup) => cleanup());
  });

  it.each([
    ["callback", callbackRequest],
    ["setup", setupRequest],
    ["Marketplace callback", marketplaceRequest],
  ] as const)("returns a private 409 from %s for an existing binding", async (_route, request) => {
    boundOrg = otherOrg;
    await expectPrivateConflict(await request());
    expect(write).not.toHaveBeenCalled();
    expect(syncRepos).not.toHaveBeenCalled();
  });

  it.each([
    ["callback", callbackRequest, "/dashboard/target-team/repos/connect?tab=available"],
    ["setup", setupRequest, "/dashboard/target-team/settings/github?sync=success"],
  ] as const)(
    "allows %s to re-link an installation to the same org",
    async (_route, request, path) => {
      boundOrg = targetOrg;
      const response = await request();
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(`http://localhost${path}`);
    }
  );

  it.each([
    ["callback", callbackRequest],
    ["setup", setupRequest],
    ["Marketplace callback", marketplaceRequest],
  ] as const)(
    "returns a private 409 from %s when a concurrent write wins",
    async (_route, request) => {
      const cause = Object.assign(new Error(`Duplicate installation for ${otherOrg.name}`), {
        code: "23505",
        constraint_name: "orgs_github_installation_id_unique",
      });
      write.mockRejectedValueOnce(new DrizzleQueryError("write", [], cause));
      await expectPrivateConflict(await request());
      expect(syncRepos).not.toHaveBeenCalled();
    }
  );

  it("rejects a conflicting installation when the resolver is called directly", async () => {
    boundOrg = otherOrg;
    await expect(recoverInstallation()).rejects.toMatchObject({
      statusCode: 409,
      message: "GitHub installation is already linked to an organization",
    });
    expect(write).not.toHaveBeenCalled();
  });
});
