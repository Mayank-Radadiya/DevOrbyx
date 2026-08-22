import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import crypto from "crypto";
import { NextRequest } from "next/server";
import { POST as createTokenPost, GET as listTokensGet } from "../src/app/api/user/tokens/route";
import { DELETE as revokeTokenDelete } from "../src/app/api/user/tokens/[tokenId]/route";
import { GET as testAuthGet } from "../src/app/api/test-auth/route";
import { auth } from "../src/lib/auth";
import {
  requireUser,
  getServerSession,
  getCurrentUser,
  UnauthorizedError,
} from "../src/lib/auth-utils";
import {
  createPersonalAccessToken,
  listPersonalAccessTokens,
  revokePersonalAccessToken,
  hashToken,
  generateRawToken,
  PAT_PREFIX,
} from "../src/lib/pat";
import { eq, sql } from "drizzle-orm";
import { db, personalAccessTokens, users } from "@/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";

const mockAuthUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  name: "octodev",
  avatarUrl: "https://github.com/octodev.png",
  githubId: "98765432",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_pat_test_123",
  userId: testUserId,
  token: "valid_session_token_123",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "TestAgent/1.0",
};

describe("Task 98: Personal Access Tokens (PAT) - Core Token Logic", () => {
  it("generates raw token with do_pat_ prefix and 64 hex entropy characters", () => {
    const rawToken = generateRawToken();
    expect(rawToken.startsWith(PAT_PREFIX)).toBe(true);
    expect(rawToken.length).toBe(71); // 7 ("do_pat_") + 64 hex chars
    expect(rawToken).toMatch(/^do_pat_[0-9a-f]{64}$/);
  });

  it("hashes tokens correctly using SHA-256", () => {
    const testToken = "do_pat_11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff";
    const expectedHash = crypto.createHash("sha256").update(testToken).digest("hex");
    const actualHash = hashToken(testToken);

    expect(actualHash).toBe(expectedHash);
    expect(actualHash.length).toBe(64);
    expect(actualHash).not.toBe(testToken);
  });

  it("The Hash Verification Test: asserts token_hash in DB does NOT equal raw token", async () => {
    let capturedInsertValues: any = null;

    const dbInsertSpy = spyOn(db, "insert").mockImplementation((() => ({
      values: (vals: any) => ({
        returning: async () => {
          capturedInsertValues = vals;
          return [
            {
              id: "t1111111-1111-1111-1111-111111111111",
              ...vals,
              createdAt: new Date(),
            },
          ];
        },
      }),
    })) as never);

    try {
      const result = await createPersonalAccessToken({
        userId: testUserId,
        name: "CLI Token",
        expiresInDays: 30,
      });

      // 1. Raw token is returned in result
      expect(result.token).toBeDefined();
      expect(result.token.startsWith("do_pat_")).toBe(true);

      // 2. Zero-Knowledge: database record contains ONLY the SHA-256 hash
      expect(capturedInsertValues).toBeDefined();
      expect(capturedInsertValues.tokenHash).toBeDefined();
      expect(capturedInsertValues.tokenHash).not.toBe(result.token);
      expect(capturedInsertValues.tokenHash).toBe(hashToken(result.token));
      expect(capturedInsertValues.prefix).toBe(result.token.slice(0, 16));
      expect(capturedInsertValues.userId).toBe(testUserId);
      expect(capturedInsertValues.name).toBe("CLI Token");
      expect(capturedInsertValues.expiresAt).toBeInstanceOf(Date);
    } finally {
      dbInsertSpy.mockRestore();
    }
  });
});

describe("Task 98: POST /api/user/tokens (Token Generation API)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
  });

  it("rejects unauthenticated requests with 401 Unauthorized", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest("http://localhost:3000/api/user/tokens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "My Token" }),
    });

    const res = await createTokenPost(req);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain("Unauthorized");
  });

  it("rejects invalid JSON request body with 400 Bad Request", async () => {
    const req = new NextRequest("http://localhost:3000/api/user/tokens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "invalid-json{",
    });

    const res = await createTokenPost(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Invalid JSON");
  });

  it("rejects empty token name with 400 Bad Request", async () => {
    const req = new NextRequest("http://localhost:3000/api/user/tokens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "   " }),
    });

    const res = await createTokenPost(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe("Validation failed");
    expect(data.details?.name).toBeDefined();
  });

  it("rejects invalid expires_in_days (negative or zero) with 400 Bad Request", async () => {
    const req = new NextRequest("http://localhost:3000/api/user/tokens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "CLI Key", expires_in_days: -5 }),
    });

    const res = await createTokenPost(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe("Validation failed");
    expect(data.details?.expires_in_days).toBeDefined();
  });

  it("generates a new PAT and returns the raw token exactly once", async () => {
    let insertedTokenHash = "";
    const dbInsertSpy = spyOn(db, "insert").mockImplementation((() => ({
      values: (vals: any) => ({
        returning: async () => {
          insertedTokenHash = vals.tokenHash;
          return [
            {
              id: "t1234567-1111-1111-1111-111111111111",
              userId: vals.userId,
              name: vals.name,
              tokenHash: vals.tokenHash,
              prefix: vals.prefix,
              expiresAt: vals.expiresAt,
              lastUsedAt: null,
              createdAt: new Date(),
            },
          ];
        },
      }),
    })) as never);

    try {
      const req = new NextRequest("http://localhost:3000/api/user/tokens", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Deploy Script Token", expires_in_days: 90 }),
      });

      const res = await createTokenPost(req);
      expect(res.status).toBe(201);
      const data = await res.json();

      expect(data.id).toBe("t1234567-1111-1111-1111-111111111111");
      expect(data.name).toBe("Deploy Script Token");
      expect(data.token).toBeDefined();
      expect(data.token.startsWith("do_pat_")).toBe(true);
      expect(data.prefix).toBe(data.token.slice(0, 16));
      expect(data.expiresAt).toBeDefined();
      expect(data.createdAt).toBeDefined();

      // Zero-Knowledge: hash in DB matches SHA-256 of returned raw token
      expect(insertedTokenHash).toBe(hashToken(data.token));
      expect(insertedTokenHash).not.toBe(data.token);
    } finally {
      dbInsertSpy.mockRestore();
    }
  });
});

describe("Task 98: GET /api/user/tokens (Token Listing API)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
  });

  it("rejects unauthenticated requests with 401 Unauthorized", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest("http://localhost:3000/api/user/tokens");
    const res = await listTokensGet(req);
    expect(res.status).toBe(401);
  });

  it("returns list of tokens with metadata and prefix, never raw token or token_hash", async () => {
    const mockTokens = [
      {
        id: "t1111111-1111-1111-1111-111111111111",
        name: "CLI Token",
        prefix: "do_pat_abcd1234",
        expiresAt: new Date(Date.now() + 86400000),
        lastUsedAt: new Date(Date.now() - 3600000),
        createdAt: new Date(Date.now() - 86400000),
      },
      {
        id: "t2222222-2222-2222-2222-222222222222",
        name: "CI/CD Key",
        prefix: "do_pat_5678efgh",
        expiresAt: null,
        lastUsedAt: null,
        createdAt: new Date(Date.now() - 172800000),
      },
    ];

    const dbSelectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          orderBy: async () => mockTokens,
        }),
      }),
    })) as never);

    try {
      const req = new NextRequest("http://localhost:3000/api/user/tokens");
      const res = await listTokensGet(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBe(2);

      for (const item of data) {
        expect(item.id).toBeDefined();
        expect(item.name).toBeDefined();
        expect(item.prefix).toBeDefined();
        expect(item.prefix.startsWith("do_pat_")).toBe(true);
        expect(item.token).toBeUndefined();
        expect(item.tokenHash).toBeUndefined();
        expect(item.token_hash).toBeUndefined();
      }
    } finally {
      dbSelectSpy.mockRestore();
    }
  });
});

describe("Task 98: DELETE /api/user/tokens/[tokenId] (Token Revocation API)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
  });

  it("rejects unauthenticated requests with 401 Unauthorized", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest(
      "http://localhost:3000/api/user/tokens/t1111111-1111-1111-1111-111111111111",
      { method: "DELETE" }
    );
    const res = await revokeTokenDelete(req, {
      params: Promise.resolve({ tokenId: "t1111111-1111-1111-1111-111111111111" }),
    });

    expect(res.status).toBe(401);
  });

  it("returns 400 Bad Request on invalid tokenId format (non-UUID)", async () => {
    const req = new NextRequest("http://localhost:3000/api/user/tokens/invalid-id-format", {
      method: "DELETE",
    });
    const res = await revokeTokenDelete(req, {
      params: Promise.resolve({ tokenId: "invalid-id-format" }),
    });

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Invalid token ID format");
  });

  it("returns 404 Not Found if token does not exist or belongs to another user", async () => {
    const dbDeleteSpy = spyOn(db, "delete").mockImplementation((() => ({
      where: () => ({
        returning: async () => [],
      }),
    })) as never);

    try {
      const req = new NextRequest(
        "http://localhost:3000/api/user/tokens/00000000-0000-0000-0000-000000000000",
        { method: "DELETE" }
      );
      const res = await revokeTokenDelete(req, {
        params: Promise.resolve({ tokenId: "00000000-0000-0000-0000-000000000000" }),
      });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toBe("Token not found");
    } finally {
      dbDeleteSpy.mockRestore();
    }
  });

  it("successfully revokes token and returns 200 OK", async () => {
    const targetTokenId = "d1111111-1111-1111-1111-111111111111";

    const dbDeleteSpy = spyOn(db, "delete").mockImplementation((() => ({
      where: () => ({
        returning: async () => [{ id: targetTokenId }],
      }),
    })) as never);

    try {
      const req = new NextRequest(`http://localhost:3000/api/user/tokens/${targetTokenId}`, {
        method: "DELETE",
      });
      const res = await revokeTokenDelete(req, {
        params: Promise.resolve({ tokenId: targetTokenId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.message).toContain("revoked");
      expect(data.id).toBe(targetTokenId);
    } finally {
      dbDeleteSpy.mockRestore();
    }
  });
});

describe("Task 98: Auth Middleware / Verification with Personal Access Tokens (PAT)", () => {
  it("authenticates requests with Authorization: Bearer <RAW_PAT> header", async () => {
    const rawToken = "do_pat_abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";
    const hashed = hashToken(rawToken);

    const mockPatRow = {
      id: "pat-1111-uuid",
      userId: testUserId,
      name: "Automation Key",
      tokenHash: hashed,
      prefix: "do_pat_abcdef01",
      expiresAt: new Date(Date.now() + 86400000), // Valid tomorrow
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

    const dbSelectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: (table: any) => ({
        where: () => ({
          limit: async () => {
            // Check which table is being queried
            if (table === personalAccessTokens || table?.name === "personal_access_tokens") {
              return [mockPatRow];
            }
            return [mockAuthUser];
          },
        }),
      }),
    })) as never);

    try {
      const req = new NextRequest("http://localhost:3000/api/test-auth", {
        headers: {
          authorization: `Bearer ${rawToken}`,
        },
      });

      const sessionData = await getServerSession(req);
      expect(sessionData).not.toBeNull();
      expect(sessionData?.user.id).toBe(testUserId);
      expect(sessionData?.user.email).toBe("developer@devorbit.com");
      expect(sessionData?.session.token).toBe(hashed);
      expect(sessionData?.session.userAgent).toContain("PAT");

      const currentUser = await getCurrentUser(req);
      expect(currentUser?.id).toBe(testUserId);

      // Verify protected route accepts PAT
      const res = await testAuthGet(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.status).toBe("authenticated");
      expect(json.userId).toBe(testUserId);
      expect(updatedLastUsed).toBe(true);
    } finally {
      dbSelectSpy.mockRestore();
      dbUpdateSpy.mockRestore();
    }
  });

  it("rejects expired PAT tokens with 401 / null", async () => {
    const rawToken = "do_pat_expiredtoken1234567890123456789012345678901234567890123456789012";
    const hashed = hashToken(rawToken);

    const expiredPatRow = {
      id: "pat-expired-uuid",
      userId: testUserId,
      name: "Old Key",
      tokenHash: hashed,
      prefix: "do_pat_expiredt",
      expiresAt: new Date(Date.now() - 86400000), // Expired yesterday
      lastUsedAt: null,
      createdAt: new Date(Date.now() - 172800000),
    };

    const dbSelectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [expiredPatRow],
        }),
      }),
    })) as never);

    try {
      const req = new NextRequest("http://localhost:3000/api/test-auth", {
        headers: {
          authorization: `Bearer ${rawToken}`,
        },
      });

      const session = await getServerSession(req);
      expect(session).toBeNull();

      expect(async () => {
        await requireUser(req);
      }).toThrow(UnauthorizedError);

      const res = await testAuthGet(req);
      expect(res.status).toBe(401);
    } finally {
      dbSelectSpy.mockRestore();
    }
  });

  it("rejects revoked / non-existent PAT tokens with 401 / null", async () => {
    const rawToken = "do_pat_revokedtoken123456789012345678901234567890123456789012345678901";

    const dbSelectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    })) as never);

    try {
      const req = new NextRequest("http://localhost:3000/api/test-auth", {
        headers: {
          authorization: `Bearer ${rawToken}`,
        },
      });

      const session = await getServerSession(req);
      expect(session).toBeNull();

      const res = await testAuthGet(req);
      expect(res.status).toBe(401);
    } finally {
      dbSelectSpy.mockRestore();
    }
  });

  it("falls back to Better Auth when non-PAT authorization header is used", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    try {
      const req = new NextRequest("http://localhost:3000/api/test-auth", {
        headers: {
          cookie: "better-auth.session_token=valid_session",
        },
      });

      const session = await getServerSession(req);
      expect(session).not.toBeNull();
      expect(session?.user.id).toBe(testUserId);
      expect(getSessionSpy).toHaveBeenCalled();
    } finally {
      getSessionSpy.mockRestore();
    }
  });
});

describe("Task 98: Live Database Integration & End-to-End Workflow", () => {
  it("executes full lifecycle: generate -> list -> authenticate -> revoke -> verify block", async () => {
    let dbConnected = true;
    try {
      await db.execute(sql`SELECT 1`);
    } catch {
      dbConnected = false;
    }

    if (!dbConnected) {
      console.warn("Database not reachable. Skipping live database lifecycle test.");
      return;
    }

    // 1. Create a test user in DB
    const uniqueSuffix = Date.now().toString();
    const [testUser] = await db
      .insert(users)
      .values({
        githubId: `gh_pat_test_${uniqueSuffix}`,
        githubUsername: `pat_tester_${uniqueSuffix}`,
        email: `pat_${uniqueSuffix}@devorbit.test`,
        emailVerified: true,
      })
      .returning();

    try {
      // 2. Generate PAT via createPersonalAccessToken
      const patResult = await createPersonalAccessToken({
        userId: testUser.id,
        name: "E2E CLI Key",
        expiresInDays: 7,
      });

      expect(patResult.token).toBeDefined();
      expect(patResult.token.startsWith("do_pat_")).toBe(true);

      // Verify token_hash in DB
      const [storedToken] = await db
        .select()
        .from(personalAccessTokens)
        .where(eq(personalAccessTokens.id, patResult.id));

      expect(storedToken).toBeDefined();
      expect(storedToken.tokenHash).toBe(hashToken(patResult.token));
      expect(storedToken.tokenHash).not.toBe(patResult.token);

      // 3. Authenticate with raw token using Authorization: Bearer
      const authReq = new NextRequest("http://localhost:3000/api/test-auth", {
        headers: {
          authorization: `Bearer ${patResult.token}`,
        },
      });

      const res = await testAuthGet(authReq);
      expect(res.status).toBe(200);
      const authData = await res.json();
      expect(authData.status).toBe("authenticated");
      expect(authData.userId).toBe(testUser.id);

      // 4. List tokens for user
      const listTokens = await listPersonalAccessTokens(testUser.id);
      expect(listTokens.length).toBe(1);
      expect(listTokens[0].name).toBe("E2E CLI Key");
      expect(listTokens[0].prefix).toBe(patResult.prefix);

      // 5. Revoke token
      const revoked = await revokePersonalAccessToken(testUser.id, patResult.id);
      expect(revoked).toBe(true);

      // 6. Verify subsequent requests with raw token fail immediately
      const postRevokeReq = new NextRequest("http://localhost:3000/api/test-auth", {
        headers: {
          authorization: `Bearer ${patResult.token}`,
        },
      });

      const postRevokeRes = await testAuthGet(postRevokeReq);
      expect(postRevokeRes.status).toBe(401);
    } finally {
      // Clean up test user (cascades to tokens)
      await db.delete(users).where(eq(users.id, testUser.id));
    }
  });
});
