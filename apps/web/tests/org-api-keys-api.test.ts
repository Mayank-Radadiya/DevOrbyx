import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  POST as createKeyPost,
  GET as listKeysGet,
} from "../src/app/api/orgs/[orgId]/settings/api-keys/route";
import { DELETE as revokeKeyDelete } from "../src/app/api/orgs/[orgId]/settings/api-keys/[keyId]/route";
import { hashApiKey } from "../src/lib/api-auth";
import * as auditLogger from "../src/lib/audit-logger";
import { auth } from "../src/lib/auth";
import { db, type orgApiKeys } from "@/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a5555555-5555-5555-5555-555555555555";
const testOrgId = "b5555555-5555-5555-5555-555555555555";
const testKeyId = "k5555555-5555-5555-5555-555555555555";

const mockAuthUser = {
  id: testUserId,
  email: "owner@devorbit.com",
  name: "orgowner",
  avatarUrl: "https://github.com/orgowner.png",
  githubId: "111222333",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_apikey_test",
  userId: testUserId,
  token: "valid_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "TestAgent/1.0",
};

const existingKeys = [
  {
    id: testKeyId,
    name: "CI Runner",
    prefix: "do_org_abcd1234",
    scopes: ["read:repos"],
    expiresAt: null,
    lastUsedAt: null,
    createdAt: new Date("2026-01-01"),
  },
];

/** Role query is distinguished by fields.role; list query has no role field. */
function spyOnRoleAndList(role: string | null, keys: unknown[] = existingKeys) {
  return spyOn(db, "select").mockImplementation(((fields?: Record<string, unknown>) => {
    if (fields && fields.role) {
      return {
        from: () => ({
          where: () => ({
            limit: async () => (role ? [{ orgId: testOrgId, role }] : []),
          }),
        }),
      };
    }
    return {
      from: () => ({
        where: () => ({
          orderBy: async () => keys,
        }),
      }),
    };
  }) as never);
}

describe("Task 128: Organization API Key Management API", () => {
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

  it("POST creates a key and returns the raw key exactly once with only the hash stored", async () => {
    const roleSpy = spyOnRoleAndList("maintainer");
    const auditSpy = spyOn(auditLogger, "logAuditAction").mockResolvedValue({ success: true });
    const inserts: (typeof orgApiKeys.$inferInsert)[] = [];

    const insertSpy = spyOn(db, "insert").mockImplementation((() => ({
      values: (vals: typeof orgApiKeys.$inferInsert) => ({
        returning: async () => {
          inserts.push(vals);
          return [{ id: testKeyId, ...vals, createdAt: new Date() }];
        },
      }),
    })) as never);

    try {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/settings/api-keys`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Reporting Script",
          expires_in_days: 30,
          scopes: ["read:guardrails"],
        }),
      });

      const res = await createKeyPost(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(201);

      const data = await res.json();
      expect(data.key).toMatch(/^do_org_[0-9a-f]{64}$/);

      // Only the irreversible hash is persisted
      expect(inserts).toHaveLength(1);
      const [capturedInsertValues] = inserts;
      expect(capturedInsertValues.keyHash).toBe(hashApiKey(data.key));
      expect(capturedInsertValues.keyHash).not.toBe(data.key);
      expect(capturedInsertValues.orgId).toBe(testOrgId);
      expect(capturedInsertValues.createdBy).toBe(testUserId);
      expect(capturedInsertValues.scopes).toEqual(["read:guardrails"]);
      expect(auditSpy).toHaveBeenCalledWith({
        orgId: testOrgId,
        actorId: testUserId,
        action: "api_key.created",
        targetType: "api_key",
        targetId: testKeyId,
        metadata: {
          name: "Reporting Script",
          scopes: ["read:guardrails"],
          prefix: data.prefix,
        },
      });
    } finally {
      roleSpy.mockRestore();
      insertSpy.mockRestore();
      auditSpy.mockRestore();
    }
  });

  it("POST rejects invalid scopes and missing name with 400", async () => {
    const roleSpy = spyOnRoleAndList("maintainer");

    try {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/settings/api-keys`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "", scopes: ["admin:everything"] }),
      });

      const res = await createKeyPost(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe("Validation failed");
    } finally {
      roleSpy.mockRestore();
    }
  });

  it("POST rejects contributors with 403", async () => {
    const roleSpy = spyOnRoleAndList("contributor");

    try {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/settings/api-keys`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Nope", scopes: ["read:repos"] }),
      });

      const res = await createKeyPost(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(403);
    } finally {
      roleSpy.mockRestore();
    }
  });

  it("GET lists keys without exposing raw key or hash", async () => {
    const roleSpy = spyOnRoleAndList("maintainer");

    try {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/settings/api-keys`, {
        method: "GET",
      });

      const res = await listKeysGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBe(1);
      expect(data[0].name).toBe("CI Runner");
      const serialized = JSON.stringify(data);
      expect(serialized).not.toContain("keyHash");
      expect(serialized).not.toContain("do_org_".padEnd(20, "x"));
    } finally {
      roleSpy.mockRestore();
    }
  });

  it("DELETE revokes a key owned by the org", async () => {
    const roleSpy = spyOnRoleAndList("maintainer");
    const auditSpy = spyOn(auditLogger, "logAuditAction").mockResolvedValue({ success: true });

    const deleteSpy = spyOn(db, "delete").mockImplementation((() => ({
      where: () => ({
        returning: async () => [{ id: testKeyId }],
      }),
    })) as never);

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/settings/api-keys/${testKeyId}`,
        { method: "DELETE" }
      );

      const res = await revokeKeyDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, keyId: testKeyId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(auditSpy).toHaveBeenCalledWith({
        orgId: testOrgId,
        actorId: testUserId,
        action: "api_key.revoked",
        targetType: "api_key",
        targetId: testKeyId,
      });
    } finally {
      roleSpy.mockRestore();
      deleteSpy.mockRestore();
      auditSpy.mockRestore();
    }
  });

  it("DELETE returns 404 for a key belonging to another org", async () => {
    const roleSpy = spyOnRoleAndList("maintainer");

    const deleteSpy = spyOn(db, "delete").mockImplementation((() => ({
      where: () => ({
        returning: async () => [],
      }),
    })) as never);

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/settings/api-keys/${testKeyId}`,
        { method: "DELETE" }
      );

      const res = await revokeKeyDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, keyId: testKeyId }),
      });

      expect(res.status).toBe(404);
    } finally {
      roleSpy.mockRestore();
      deleteSpy.mockRestore();
    }
  });
});
