import { describe, expect, it, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { GET } from "../src/app/api/v1/auth/verify/route";
import { auth } from "../src/lib/auth";
import { hashToken } from "../src/lib/pat";
import { db, personalAccessTokens } from "@/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const rawToken = "do_pat_abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";

const mockUserRow = {
  id: "b2222222-2222-2222-2222-222222222222",
  email: "developer@devorbit.com",
  githubUsername: "octodev",
  avatarUrl: "https://github.com/octodev.png",
  githubId: "98765432",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("GET /api/v1/auth/verify", () => {
  it("returns 401 without credentials", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
    try {
      const res = await GET(new NextRequest("http://localhost/api/v1/auth/verify"));
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.error).toBeDefined();
    } finally {
      getSessionSpy.mockRestore();
    }
  });

  it("returns 200 with valid PAT and user + org memberships", async () => {
    const mockPatRow = {
      id: "pat-2222-uuid",
      userId: mockUserRow.id,
      name: "CLI Token",
      tokenHash: hashToken(rawToken),
      prefix: rawToken.slice(0, 16),
      expiresAt: new Date(Date.now() + 86400000),
      lastUsedAt: null,
      createdAt: new Date(),
    };

    let updatedLastUsed = false;
    const dbUpdateSpy = spyOn(db, "update").mockImplementation((() => ({
      set: () => ({
        where: () => {
          updatedLastUsed = true;
          return Promise.resolve();
        },
      }),
    })) as never);

    // Chainable select keyed on table identity: PAT/user lookups end in .limit(),
    // the route's membership join ends at .where() awaited directly.
    const dbSelectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: (table: any) => ({
        innerJoin: () => ({
          where: async () => [
            { id: "o2222222-2222-2222-2222-222222222222", name: "Acme Inc", role: "owner" },
          ],
        }),
        where: () => ({
          limit: async () => {
            if (table === personalAccessTokens || table?.name === "personal_access_tokens") {
              return [mockPatRow];
            }
            return [mockUserRow];
          },
        }),
      }),
    })) as never);

    try {
      const res = await GET(
        new NextRequest("http://localhost/api/v1/auth/verify", {
          headers: { Authorization: `Bearer ${rawToken}` },
        })
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.valid).toBe(true);
      expect(body.user.id).toBe(mockUserRow.id);
      expect(body.user.email).toBe("developer@devorbit.com");
      expect(Array.isArray(body.orgs)).toBe(true);
      expect(body.orgs[0]).toMatchObject({
        id: expect.any(String),
        name: expect.any(String),
        role: expect.any(String),
      });
      expect(updatedLastUsed).toBe(true);
    } finally {
      dbSelectSpy.mockRestore();
      dbUpdateSpy.mockRestore();
    }
  });
});
