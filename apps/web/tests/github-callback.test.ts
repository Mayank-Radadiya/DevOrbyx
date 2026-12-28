import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as githubCallbackGet } from "../src/app/api/github/callback/route";
import { auth } from "../src/lib/auth";
import * as authority from "../src/lib/github/installation-authority";
import { db } from "../src/db";
import { mockUnclaimedInstallationTransaction } from "./helpers/github-database";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => Promise<unknown[]> & MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
  values: (vals?: unknown) => MockDbChain;
  returning: () => Promise<unknown[]>;
  set: (vals?: unknown) => MockDbChain;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
  insert: (table?: unknown) => MockDbChain;
  update: (table?: unknown) => MockDbChain;
  delete: (table?: unknown) => MockDbChain;
  transaction: <T>(cb: (tx: MockDbClient) => Promise<T>) => Promise<T>;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testInstallationId = "98765432";

const mockAuthUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  name: "octodev",
  githubUsername: "octodev",
  avatarUrl: "https://github.com/octodev.png",
  githubId: "98765432",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_github_test_123",
  userId: testUserId,
  token: "valid_github_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "GitHub-Callback-Tester/1.0",
};

let authoritySpy: ReturnType<typeof spyOn<typeof authority, "canManageGitHubInstallation">>;

beforeEach(() => {
  authoritySpy = spyOn(authority, "canManageGitHubInstallation").mockResolvedValue(true);
});

afterEach(() => authoritySpy.mockRestore());

describe("Task 44: GitHub App Installation Callback Handler (/api/github/callback)", () => {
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

  it("requires GitHub installation authority before changing an org binding", async () => {
    authoritySpy.mockResolvedValue(false);
    const session = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    const select = spyOn(dbMock, "select").mockImplementation(() => {
      const chain = {
        from: () => chain,
        where: () => chain,
        limit: async () => [{ id: testOrgId, orgId: testOrgId, role: "owner", slug: "acme-corp" }],
      };
      return chain as unknown as MockDbChain;
    });
    const update = spyOn(dbMock, "update").mockImplementation(() => {
      const chain = { set: () => chain, where: async () => [] };
      return chain as unknown as MockDbChain;
    });
    try {
      const res = await githubCallbackGet(
        new NextRequest(
          `http://localhost/api/github/callback?installation_id=${testInstallationId}&state=${testOrgId}`
        )
      );
      expect(res.status).toBe(403);
      expect(update).not.toHaveBeenCalled();
    } finally {
      session.mockRestore();
      select.mockRestore();
      update.mockRestore();
    }
  });

  it("requires GitHub installation authority before Marketplace provisioning", async () => {
    authoritySpy.mockResolvedValue(false);
    const session = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    const transaction = spyOn(dbMock, "transaction").mockRejectedValue(
      new Error("Unexpected transaction")
    );
    try {
      const response = await githubCallbackGet(
        new NextRequest(
          `http://localhost/api/github/callback?installation_id=${testInstallationId}`
        )
      );
      expect(response.status).toBe(403);
      expect(transaction).not.toHaveBeenCalled();
    } finally {
      transaction.mockRestore();
      session.mockRestore();
    }
  });

  it("omits another org's slug from the cancellation redirect", async () => {
    const session = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    const select = spyOn(dbMock, "select").mockImplementation(
      () =>
        ({
          from: () => ({ where: () => ({ limit: async () => [{ slug: "private-org" }] }) }),
        }) as unknown as MockDbChain
    );
    try {
      const response = await githubCallbackGet(
        new NextRequest(`http://localhost/api/github/callback?state=${testOrgId}`)
      );
      expect(response.headers.get("location")).toBe(
        "http://localhost/dashboard?error=installation_cancelled"
      );
    } finally {
      select.mockRestore();
      session.mockRestore();
    }
  });

  describe("Missing or Cancelled Installation ID Handling", () => {
    it("gracefully redirects to /dashboard?error=installation_cancelled when installation_id is missing without state", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      try {
        const req = new NextRequest("http://localhost:3000/api/github/callback");
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(307);
        const location = res.headers.get("location");
        expect(location).toContain("/dashboard?error=installation_cancelled");
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("gracefully redirects to /dashboard/[orgSlug]/settings?error=installation_cancelled when installation_id is missing with state", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementation(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner", slug: "acme-corp" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/github/callback?state=${testOrgId}`);
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(307);
        const location = res.headers.get("location");
        expect(location).toContain("/dashboard/acme-corp/settings?error=installation_cancelled");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });
  });

  describe("Logic Branch A: DevOrbit UI Install (state parameter present)", () => {
    let transaction: ReturnType<typeof mockUnclaimedInstallationTransaction>;

    beforeEach(() => {
      transaction = mockUnclaimedInstallationTransaction();
    });

    afterEach(() => transaction.mockRestore());

    it("returns 403 Forbidden if state parameter is not a valid UUID", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/callback?installation_id=${testInstallationId}&state=NOT_A_UUID`
        );
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Invalid organization context");
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("IDOR Protection: returns 403 Forbidden if caller has no membership in target organization", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // Mock getUserOrgRole query returning empty
      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/callback?installation_id=${testInstallationId}&state=${testOrgId}`
        );
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Insufficient permissions");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("IDOR Protection: returns 403 Forbidden if caller only has 'contributor' role in target organization", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // Mock getUserOrgRole query returning contributor
      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "contributor" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/callback?installation_id=${testInstallationId}&state=${testOrgId}`
        );
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Insufficient permissions");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 404 Not Found if target organization does not exist", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // 1. getUserOrgRole -> owner
      // 2. targetOrg lookup -> empty
      let callCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        } as unknown as MockDbChain;
      });

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/callback?installation_id=${testInstallationId}&state=${testOrgId}`
        );
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(404);
        const data = await res.json();
        expect(data.error).toContain("Organization not found");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("successfully links installation_id and redirects to /dashboard/[orgSlug]/repos/connect for an owner", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let callCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          // getUserOrgRole
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // targetOrg query
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: testOrgId, slug: "orbit-labs" }],
            }),
          }),
        } as unknown as MockDbChain;
      });

      let updatedValues: unknown = null;
      const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
        () =>
          ({
            set: (vals: unknown) => {
              updatedValues = vals;
              return {
                where: async () => [{ id: testOrgId }],
              };
            },
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/callback?installation_id=${testInstallationId}&state=${testOrgId}`
        );
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(307);
        const location = res.headers.get("location");
        expect(location).toContain("/dashboard/orbit-labs/repos/connect");

        expect(updatedValues).toBeDefined();
        expect((updatedValues as { githubInstallationId?: string }).githubInstallationId).toBe(
          testInstallationId
        );
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });

    it("successfully links installation_id for a maintainer role", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let callCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          // getUserOrgRole -> maintainer
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // targetOrg query
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: testOrgId, slug: "team-infra" }],
            }),
          }),
        } as unknown as MockDbChain;
      });

      const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
        () =>
          ({
            set: () => ({
              where: async () => [{ id: testOrgId }],
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/callback?installation_id=${testInstallationId}&state=${testOrgId}`
        );
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(307);
        const location = res.headers.get("location");
        expect(location).toContain("/dashboard/team-infra/repos/connect");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });

    it("re-installation: cleanly overwrites existing github_installation_id", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let callCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [
                { id: testOrgId, slug: "orbit-reinstall", githubInstallationId: "old-id-111" },
              ],
            }),
          }),
        } as unknown as MockDbChain;
      });

      let updatedPayload: unknown = null;
      const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
        () =>
          ({
            set: (vals: unknown) => {
              updatedPayload = vals;
              return {
                where: async () => [{ id: testOrgId }],
              };
            },
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/callback?installation_id=new-installation-999&state=${testOrgId}`
        );
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(307);
        const location = res.headers.get("location");
        expect(location).toContain("/dashboard/orbit-reinstall/repos/connect");
        expect((updatedPayload as { githubInstallationId?: string }).githubInstallationId).toBe(
          "new-installation-999"
        );
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });
  });

  describe("Logic Branch B: Marketplace Origin Install (no state parameter)", () => {
    it("The Marketplace Origin Test: provisions new org with owner role, saves installation_id, and redirects", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let insertedOrg: unknown = null;
      let insertedMembership: unknown = null;

      const mockTx: MockDbClient = {
        select: () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [], // No existing slug collision
              }),
            }),
          }) as unknown as MockDbChain,
        insert: (_table?: unknown) =>
          ({
            values: (vals: unknown) => {
              if ((vals as { slug?: string }).slug) {
                insertedOrg = vals;
                return {
                  returning: async () => [
                    {
                      id: "new-org-uuid-999",
                      name: (vals as { name: string }).name,
                      slug: (vals as { slug: string }).slug,
                      githubInstallationId: (vals as { githubInstallationId: string })
                        .githubInstallationId,
                    },
                  ],
                };
              }
              if ((vals as { role?: string }).role) {
                insertedMembership = vals;
                return {
                  returning: async () => [vals],
                };
              }
              return {
                returning: async () => [vals],
              };
            },
          }) as unknown as MockDbChain,
        update: () => ({}) as unknown as MockDbChain,
        delete: () => ({}) as unknown as MockDbChain,
        transaction: async (cb) => cb(mockTx),
      };

      const txSpy = spyOn(dbMock, "transaction").mockImplementationOnce(async (cb) => cb(mockTx));

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/callback?installation_id=${testInstallationId}`
        );
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(307);
        const location = res.headers.get("location");
        expect(location).toContain("/dashboard/octodev/welcome");

        expect(insertedOrg).toBeDefined();
        expect((insertedOrg as { name: string }).name).toBe("octodev's Org");
        expect((insertedOrg as { slug: string }).slug).toBe("octodev");
        expect((insertedOrg as { githubInstallationId: string }).githubInstallationId).toBe(
          testInstallationId
        );

        expect(insertedMembership).toBeDefined();
        expect((insertedMembership as { orgId: string }).orgId).toBe("new-org-uuid-999");
        expect((insertedMembership as { userId: string }).userId).toBe(testUserId);
        expect((insertedMembership as { role: string }).role).toBe("owner");
      } finally {
        getSessionSpy.mockRestore();
        txSpy.mockRestore();
      }
    });

    it("provisions new org with collision-safe slug when base slug is already taken", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let insertedOrg: unknown = null;
      let lookups = 0;

      const mockTx: MockDbClient = {
        select: () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => (++lookups === 1 ? [] : [{ id: "existing-org-id" }]),
              }),
            }),
          }) as unknown as MockDbChain,
        insert: () =>
          ({
            values: (vals: unknown) => {
              if (!insertedOrg) {
                insertedOrg = vals;
                return {
                  returning: async () => [
                    {
                      id: "new-org-collision-uuid",
                      name: (vals as { name: string }).name,
                      slug: (vals as { slug: string }).slug,
                      githubInstallationId: (vals as { githubInstallationId: string })
                        .githubInstallationId,
                    },
                  ],
                };
              }
              return {
                returning: async () => [vals],
              };
            },
          }) as unknown as MockDbChain,
        update: () => ({}) as unknown as MockDbChain,
        delete: () => ({}) as unknown as MockDbChain,
        transaction: async (cb) => cb(mockTx),
      };

      const txSpy = spyOn(dbMock, "transaction").mockImplementationOnce(async (cb) => cb(mockTx));

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/github/callback?installation_id=${testInstallationId}`
        );
        const res = await githubCallbackGet(req);

        expect(res.status).toBe(307);
        const location = res.headers.get("location");
        expect(location).toContain("/dashboard/");
        expect(location).toContain("/welcome");

        expect(insertedOrg).toBeDefined();
        const slug = (insertedOrg as { slug: string }).slug;
        expect(slug.startsWith("octodev-")).toBe(true);
      } finally {
        getSessionSpy.mockRestore();
        txSpy.mockRestore();
      }
    });
  });
});
