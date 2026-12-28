import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { resolveActiveInstallation } from "../src/lib/github/installation-resolver";
import * as githubLib from "../src/lib/github";
import { db } from "../src/db";
import { mockUnclaimedInstallationTransaction } from "./helpers/github-database";

const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testUserId = "a1111111-1111-1111-1111-111111111111";

describe("GitHub App Installation Resolver (installation-resolver.ts)", () => {
  let selectSpy: ReturnType<typeof spyOn>;
  let updateSpy: ReturnType<typeof spyOn>;
  let appOctokitSpy: ReturnType<typeof spyOn>;
  let transaction: ReturnType<typeof mockUnclaimedInstallationTransaction>;
  let updatedValues: any = null;

  beforeEach(() => {
    updatedValues = null;
    transaction = mockUnclaimedInstallationTransaction();
    updateSpy = spyOn(db, "update").mockImplementation((() => ({
      set: (vals: any) => {
        updatedValues = vals;
        return {
          where: () => ({ returning: async () => [{ id: testOrgId }] }),
        };
      },
    })) as any);
  });

  afterEach(() => {
    transaction.mockRestore();
    updateSpy?.mockRestore();
    selectSpy?.mockRestore();
    appOctokitSpy?.mockRestore();
  });

  it("discovers active installation via candidate username and saves it to DB", async () => {
    selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => {
          const chain: any = Promise.resolve([{ githubUsername: "octocat", name: "The Octocat" }]);
          chain.limit = () => Promise.resolve([{ githubUsername: "octocat", name: "The Octocat" }]);
          return chain;
        },
      }),
    })) as any);

    const mockAppOctokit = {
      rest: {
        apps: {
          getUserInstallation: async ({ username }: { username: string }) => {
            if (username === "octocat") {
              return { data: { id: 888777, suspended_at: null } };
            }
            throw { status: 404 };
          },
          getOrgInstallation: async () => {
            throw { status: 404 };
          },
          listInstallations: async () => ({ data: [] }),
        },
      },
    };
    appOctokitSpy = spyOn(githubLib, "getAppOctokit").mockReturnValue(mockAppOctokit as any);

    const result = await resolveActiveInstallation({
      orgId: testOrgId,
      userId: testUserId,
      orgSlug: "octo-org",
      orgName: "Octo Org",
    });

    expect(result).toBe("888777");
    expect(updatedValues?.githubInstallationId).toBe("888777");
  });

  it("discovers active installation via org slug when user has no direct personal installation", async () => {
    selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => {
          const chain: any = Promise.resolve([]);
          chain.limit = () => Promise.resolve([]);
          return chain;
        },
      }),
    })) as any);

    const mockAppOctokit = {
      rest: {
        apps: {
          getUserInstallation: async () => {
            throw { status: 404 };
          },
          getOrgInstallation: async ({ org }: { org: string }) => {
            if (org === "acme-corp") {
              return { data: { id: 999111, suspended_at: null } };
            }
            throw { status: 404 };
          },
          listInstallations: async () => ({ data: [] }),
        },
      },
    };
    appOctokitSpy = spyOn(githubLib, "getAppOctokit").mockReturnValue(mockAppOctokit as any);

    const result = await resolveActiveInstallation({
      orgId: testOrgId,
      userId: testUserId,
      orgSlug: "acme-corp",
      orgName: "Acme Corp",
    });

    expect(result).toBe("999111");
    expect(updatedValues?.githubInstallationId).toBe("999111");
  });

  it("skips excluded/stale installation ID and finds new active installation from listInstallations", async () => {
    selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => {
          const chain: any = Promise.resolve([{ githubUsername: "R-Mayank", name: "Mayank" }]);
          chain.limit = () => Promise.resolve([{ githubUsername: "R-Mayank", name: "Mayank" }]);
          return chain;
        },
      }),
    })) as any);

    const mockAppOctokit = {
      rest: {
        apps: {
          getUserInstallation: async () => {
            throw { status: 404 };
          },
          getOrgInstallation: async () => {
            throw { status: 404 };
          },
          listInstallations: async () => ({
            data: [
              { id: 155971347, account: { login: "R-Mayank" }, suspended_at: null }, // stale ID
              { id: 160491235, account: { login: "R-Mayank" }, suspended_at: null }, // fresh ID
            ],
          }),
        },
      },
    };
    appOctokitSpy = spyOn(githubLib, "getAppOctokit").mockReturnValue(mockAppOctokit as any);

    const result = await resolveActiveInstallation({
      orgId: testOrgId,
      userId: testUserId,
      orgSlug: "jon99",
      orgName: "Jon",
      excludeInstallationId: "155971347",
    });

    expect(result).toBe("160491235");
    expect(updatedValues?.githubInstallationId).toBe("160491235");
  });

  it("returns null for a sole active installation without an identity match", async () => {
    selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => {
          const chain: any = Promise.resolve([{ githubUsername: "user1", name: "User One" }]);
          chain.limit = () => Promise.resolve([{ githubUsername: "user1", name: "User One" }]);
          return chain;
        },
      }),
    })) as any);

    const mockAppOctokit = {
      rest: {
        apps: {
          getUserInstallation: async () => {
            throw { status: 404 };
          },
          getOrgInstallation: async () => {
            throw { status: 404 };
          },
          listInstallations: async () => ({
            data: [{ id: 777666, account: { login: "custom-company" }, suspended_at: null }],
          }),
        },
      },
    };
    appOctokitSpy = spyOn(githubLib, "getAppOctokit").mockReturnValue(mockAppOctokit as any);

    const result = await resolveActiveInstallation({
      orgId: testOrgId,
      userId: testUserId,
      orgSlug: "some-org",
      orgName: "Some Org",
    });

    expect(result).toBeNull();
    expect(updatedValues).toBeNull();
  });

  it("returns null when no active installations exist", async () => {
    selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => {
          const chain: any = Promise.resolve([]);
          chain.limit = () => Promise.resolve([]);
          return chain;
        },
      }),
    })) as any);

    const mockAppOctokit = {
      rest: {
        apps: {
          getUserInstallation: async () => {
            throw { status: 404 };
          },
          getOrgInstallation: async () => {
            throw { status: 404 };
          },
          listInstallations: async () => ({ data: [] }),
        },
      },
    };
    appOctokitSpy = spyOn(githubLib, "getAppOctokit").mockReturnValue(mockAppOctokit as any);

    const result = await resolveActiveInstallation({
      orgId: testOrgId,
      userId: testUserId,
      orgSlug: "empty-org",
      orgName: "Empty Org",
    });

    expect(result).toBeNull();
    expect(updatedValues).toBeNull();
  });
});
