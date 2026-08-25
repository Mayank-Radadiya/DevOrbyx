import { describe, expect, it, spyOn } from "bun:test";
import crypto from "crypto";
import { NextRequest } from "next/server";
import {
  createOrgApiKey,
  hashApiKey,
  generateOrgApiKey,
  verifyOrgApiKey,
  withApiKey,
} from "../src/lib/api-auth";
import { ORG_API_KEY_SCOPES } from "@/db";
import { db } from "@/db";

const testOrgId = "b2222222-2222-2222-2222-222222222222";
const testCreatorId = "a2222222-2222-2222-2222-222222222222";

function makeKeyRecord(rawKey: string, overrides: Record<string, unknown> = {}) {
  return {
    id: "k1111111-1111-1111-1111-111111111111",
    orgId: testOrgId,
    name: "CI Runner",
    keyHash: hashApiKey(rawKey),
    prefix: rawKey.slice(0, 16),
    scopes: ["read:repos", "write:repos", "read:guardrails"],
    createdBy: testCreatorId,
    expiresAt: null,
    lastUsedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

function spyOnUpdate() {
  return spyOn(db, "update").mockImplementation((() => ({
    set: () => ({
      where: () => ({
        catch: () => {},
      }),
    }),
  })) as never);
}

describe("Task 128: Organization API Key Generation & Hashing", () => {
  it("generates raw key with do_org_ prefix and 64 hex entropy characters", () => {
    const { key } = generateOrgApiKey();
    expect(key.startsWith("do_org_")).toBe(true);
    expect(key.length).toBe(71); // 7 ("do_org_") + 64 hex chars
    expect(key).toMatch(/^do_org_[0-9a-f]{64}$/);
  });

  it("generates unique keys and a display prefix of 16 chars", () => {
    const first = generateOrgApiKey();
    const second = generateOrgApiKey();
    expect(first.key).not.toBe(second.key);
    expect(first.prefix).toBe(first.key.slice(0, 16));
    expect(first.prefix.startsWith("do_org_")).toBe(true);
  });

  it("hashes keys correctly using SHA-256", () => {
    const testKey = "do_org_11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff";
    const expectedHash = crypto.createHash("sha256").update(testKey).digest("hex");
    const actualHash = hashApiKey(testKey);

    expect(actualHash).toBe(expectedHash);
    expect(actualHash.length).toBe(64);
    expect(actualHash).not.toBe(testKey);
  });

  it("The Hash Verification Test: asserts key_hash in DB does NOT equal raw key", async () => {
    let capturedInsertValues: any = null;

    const dbInsertSpy = spyOn(db, "insert").mockImplementation((() => ({
      values: (vals: any) => ({
        returning: async () => {
          capturedInsertValues = vals;
          return [
            {
              id: "k1111111-1111-1111-1111-111111111111",
              ...vals,
              createdAt: new Date(),
            },
          ];
        },
      }),
    })) as never);

    try {
      const result = await createOrgApiKey({
        orgId: testOrgId,
        name: "GitHub Actions CI Runner",
        scopes: ["read:repos", "read:guardrails"],
        createdBy: testCreatorId,
        expiresInDays: 90,
      });

      // 1. Raw key is returned to caller exactly once
      expect(result.key).toBeDefined();
      expect(result.key.startsWith("do_org_")).toBe(true);

      // 2. Zero-Knowledge: database record contains ONLY the SHA-256 hash
      expect(capturedInsertValues).toBeDefined();
      expect(capturedInsertValues.keyHash).toBeDefined();
      expect(capturedInsertValues.keyHash).not.toBe(result.key);
      expect(capturedInsertValues.keyHash).toBe(hashApiKey(result.key));
      expect(capturedInsertValues.prefix).toBe(result.key.slice(0, 16));
      expect(capturedInsertValues.orgId).toBe(testOrgId);
      expect(capturedInsertValues.createdBy).toBe(testCreatorId);
      expect(capturedInsertValues.scopes).toEqual(["read:repos", "read:guardrails"]);
      expect(capturedInsertValues.expiresAt).toBeInstanceOf(Date);
    } finally {
      dbInsertSpy.mockRestore();
    }
  });

  it("stores expiresAt as null when no expiration requested", async () => {
    let capturedInsertValues: any = null;

    const dbInsertSpy = spyOn(db, "insert").mockImplementation((() => ({
      values: (vals: any) => ({
        returning: async () => {
          capturedInsertValues = vals;
          return [{ id: "k1111111-1111-1111-1111-111111111111", ...vals, createdAt: new Date() }];
        },
      }),
    })) as never);

    try {
      await createOrgApiKey({
        orgId: testOrgId,
        name: "Never Expires",
        scopes: ["read:repos"],
        expiresInDays: null,
      });
      expect(capturedInsertValues.expiresAt).toBeNull();
    } finally {
      dbInsertSpy.mockRestore();
    }
  });
});

describe("Task 128: verifyOrgApiKey Security Checks", () => {
  it("rejects tokens without do_org_ prefix BEFORE touching the database", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation((() => {
      throw new Error("DB should never be queried for invalid token formats");
    }) as never);

    try {
      const result = await verifyOrgApiKey("do_pat_aabbccdd");
      expect(result).toBeNull();

      const result2 = await verifyOrgApiKey("random-garbage-token");
      expect(result2).toBeNull();

      const result3 = await verifyOrgApiKey("");
      expect(result3).toBeNull();

      // Format fallback saved every DB round-trip
      expect(selectSpy).not.toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("rejects tokens that do not exist in the database", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    })) as never);

    try {
      const rawKey = "do_org_" + crypto.randomBytes(32).toString("hex");
      const result = await verifyOrgApiKey(rawKey);
      expect(result).toBeNull();
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("verifies a valid unexpired key and returns its tenant org_id", async () => {
    const rawKey = "do_org_" + crypto.randomBytes(32).toString("hex");
    const record = makeKeyRecord(rawKey);

    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [record],
        }),
      }),
    })) as never);
    const updateSpy = spyOnUpdate();

    try {
      const result = await verifyOrgApiKey(rawKey);
      expect(result).not.toBeNull();
      expect(result!.orgId).toBe(testOrgId);
      expect(result!.key.id).toBe(record.id);
      expect(updateSpy).toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("rejects an expired key with 401-equivalent null result", async () => {
    const rawKey = "do_org_" + crypto.randomBytes(32).toString("hex");
    const record = makeKeyRecord(rawKey, {
      expiresAt: new Date(Date.now() - 60_000),
    });

    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [record],
        }),
      }),
    })) as never);
    const updateSpy = spyOnUpdate();

    try {
      const result = await verifyOrgApiKey(rawKey);
      expect(result).toBeNull();
      // Expired check happens before last_used_at update
      expect(updateSpy).not.toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("enforces requiredScope and rejects keys lacking it", async () => {
    const rawKey = "do_org_" + crypto.randomBytes(32).toString("hex");
    const record = makeKeyRecord(rawKey, { scopes: ["read:repos"] });

    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [record],
        }),
      }),
    })) as never);
    const updateSpy = spyOnUpdate();

    try {
      // Has read:repos -> passes
      const ok = await verifyOrgApiKey(rawKey, "read:repos");
      expect(ok).not.toBeNull();

      // Lacks write:repos -> rejected
      const denied = await verifyOrgApiKey(rawKey, "write:repos");
      expect(denied).toBeNull();
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });
});

describe("Task 128: withApiKey Route Wrapper (401/403/404)", () => {
  const handlerOk = async (_req: NextRequest, ctx: { orgId: string }) =>
    new Response(JSON.stringify({ ok: true, orgId: ctx.orgId }), { status: 200 });

  function makeRequest(token?: string) {
    return new NextRequest(`http://localhost:3000/api/v1/orgs/${testOrgId}/repos`, {
      method: "GET",
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  }

  it("returns 401 when Authorization header is missing", async () => {
    const wrapped = withApiKey(undefined, handlerOk);
    const res = await wrapped(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 for non-do_org_ tokens WITHOUT querying the database", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation((() => {
      throw new Error("DB should never be queried for wrong-prefix tokens");
    }) as never);

    try {
      const wrapped = withApiKey(undefined, handlerOk);
      const res = await wrapped(makeRequest("do_pat_aabbccdd"));
      expect(res.status).toBe(401);
      expect(selectSpy).not.toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("returns 401 for unknown/expired keys (invalid)", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    })) as never);

    try {
      const wrapped = withApiKey(undefined, handlerOk);
      const res = await wrapped(makeRequest("do_org_" + crypto.randomBytes(32).toString("hex")));
      expect(res.status).toBe(401);
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("returns 403 Forbidden when the valid key lacks the required scope", async () => {
    const rawKey = "do_org_" + crypto.randomBytes(32).toString("hex");
    const record = makeKeyRecord(rawKey, { scopes: ["read:guardrails"] });

    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [record],
        }),
      }),
    })) as never);
    const updateSpy = spyOnUpdate();

    try {
      const wrapped = withApiKey("write:repos", handlerOk);
      const res = await wrapped(makeRequest(rawKey));
      expect(res.status).toBe(403);
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("returns 404 when URL orgId does not match the key's tenant org", async () => {
    const rawKey = "do_org_" + crypto.randomBytes(32).toString("hex");
    const record = makeKeyRecord(rawKey);

    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [record],
        }),
      }),
    })) as never);
    const updateSpy = spyOnUpdate();

    try {
      const wrapped = withApiKey(undefined, handlerOk);
      const foreignOrgId = "b9999999-9999-9999-9999-999999999999";
      const req = new NextRequest(`http://localhost:3000/api/v1/orgs/${foreignOrgId}/repos`, {
        method: "GET",
        headers: { authorization: `Bearer ${rawKey}` },
      });

      const res = await wrapped(req, {
        params: Promise.resolve({ orgId: foreignOrgId }),
      });
      expect(res.status).toBe(404);
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("passes tenant context to handler for a fully valid request", async () => {
    const rawKey = "do_org_" + crypto.randomBytes(32).toString("hex");
    const record = makeKeyRecord(rawKey);

    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => [record],
        }),
      }),
    })) as never);
    const updateSpy = spyOnUpdate();

    try {
      const wrapped = withApiKey("read:repos", async (_req, ctx) => {
        expect(ctx.orgId).toBe(testOrgId);
        expect(ctx.apiKey.name).toBe("CI Runner");
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      });

      const res = await wrapped(makeRequest(rawKey), {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(200);
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("exposes the expected scope catalog", () => {
    expect(ORG_API_KEY_SCOPES).toContain("read:repos");
    expect(ORG_API_KEY_SCOPES).toContain("write:repos");
    expect(ORG_API_KEY_SCOPES).toContain("read:guardrails");
  });
});
