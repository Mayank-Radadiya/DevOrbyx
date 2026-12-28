import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  GET as byokGet,
  PUT as byokPut,
  DELETE as byokDelete,
} from "../src/app/api/orgs/[orgId]/byok/route";
import {
  GET as modelGet,
  PUT as modelPut,
} from "../src/app/api/orgs/[orgId]/repos/[repoId]/model-config/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import * as rbacModule from "../src/lib/rbac";
import * as byokClient from "../src/lib/byok-client";
import * as auditLoggerModule from "../src/lib/audit-logger";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b2222222-2222-2222-2222-222222222222";
const testRepoId = "c3333333-3333-3333-3333-333333333333";

const mockAuthUser = {
  id: testUserId,
  email: "owner@devorbit.com",
  name: "owner",
  avatarUrl: "https://github.com/owner.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_byok_test_123",
  userId: testUserId,
  token: "valid_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Byok-Tester/1.0",
};

const activeSpies: Array<ReturnType<typeof spyOn>> = [];

function trackSpy<T extends ReturnType<typeof spyOn>>(spy: T): T {
  activeSpies.push(spy);
  return spy;
}

describe("Batch 2: Cost Control, BYOK & Model Selection Suite (Tasks 110–117)", () => {
  beforeEach(() => {
    trackSpy(spyOn(authApi, "getSession")).mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    } as never);

    trackSpy(spyOn(rbacModule, "getUserOrgRole")).mockResolvedValue("owner");
    trackSpy(spyOn(rbacModule, "hasRequiredRole")).mockReturnValue(true);
  });

  afterEach(() => {
    while (activeSpies.length > 0) {
      activeSpies.pop()?.mockRestore();
    }
  });

  describe("Tasks 112, 113, 114: BYOK Keys API (/api/orgs/[orgId]/byok)", () => {
    it("returns 401 Unauthorized when unauthenticated", async () => {
      trackSpy(spyOn(authApi, "getSession")).mockResolvedValue(null as never);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/byok`, {
        method: "GET",
      });

      const res = await byokGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(401);
    });

    it("GET /byok returns configured providers metadata without plaintext keys", async () => {
      const mockCreated = new Date("2026-08-25T10:00:00Z");
      trackSpy(spyOn(db, "select")).mockReturnValue({
        from: () => ({
          where: async () => [
            {
              id: "k1111111-1111-1111-1111-111111111111",
              provider: "anthropic",
              isActive: true,
              createdAt: mockCreated,
              updatedAt: mockCreated,
            },
          ],
        }),
      } as never);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/byok`, {
        method: "GET",
      });

      const res = await byokGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].provider).toBe("anthropic");
      expect(body.data[0].key).toBeUndefined();
      expect(body.data[0].vaultSecretPath).toBeUndefined();
    });

    it("PUT /byok validates key payload and stores encrypted key in Vault", async () => {
      const putVaultSpy = trackSpy(
        spyOn(byokClient, "putByokKey").mockResolvedValue(true as never)
      );

      const auditSpy = trackSpy(
        spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue(undefined as never)
      );

      trackSpy(spyOn(db, "select")).mockReturnValue({
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      } as never);

      trackSpy(spyOn(db, "insert")).mockReturnValue({
        values: async () => undefined,
      } as never);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/byok`, {
        method: "PUT",
        body: JSON.stringify({
          provider: "openai",
          key: "sk-proj-1234567890abcdef1234567890",
        }),
      });

      const res = await byokPut(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.data.provider).toBe("openai");

      expect(putVaultSpy).toHaveBeenCalledTimes(1);
      expect(auditSpy).toHaveBeenCalledTimes(1);
    });

    it("PUT /byok rejects invalid provider or malformed key with 400", async () => {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/byok`, {
        method: "PUT",
        body: JSON.stringify({
          provider: "unsupported_provider",
          key: "short",
        }),
      });

      const res = await byokPut(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toBe("Validation failed");
    });

    it("DELETE /byok revokes key from Vault and removes DB reference", async () => {
      const deleteVaultSpy = trackSpy(
        spyOn(byokClient, "deleteByokKey").mockResolvedValue(true as never)
      );

      const auditSpy = trackSpy(
        spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue(undefined as never)
      );

      trackSpy(spyOn(db, "delete")).mockReturnValue({
        where: async () => undefined,
      } as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/byok?provider=anthropic`,
        { method: "DELETE" }
      );

      const res = await byokDelete(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(deleteVaultSpy).toHaveBeenCalledTimes(1);
      expect(auditSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("Tasks 115, 116, 117: Model Selection API (/api/.../model-config)", () => {
    it("GET /model-config returns repository active model configurations", async () => {
      trackSpy(spyOn(db, "select")).mockReturnValue({
        from: () => ({
          innerJoin: () => ({
            where: async () => [
              {
                id: "m1111111-1111-1111-1111-111111111111",
                provider: "anthropic",
                modelName: "claude-3-5-sonnet-20240620",
                isDefault: true,
              },
            ],
          }),
        }),
      } as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/model-config`,
        { method: "GET" }
      );

      const res = await modelGet(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.configs).toHaveLength(1);
      expect(body.configs[0].modelName).toBe("claude-3-5-sonnet-20240620");
    });

    it("PUT /model-config rejects unlisted or non-chat models with 400", async () => {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/model-config`,
        {
          method: "PUT",
          body: JSON.stringify({
            provider: "openai",
            modelName: "text-embedding-3-small",
          }),
        }
      );

      const res = await modelPut(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("Unsupported model");
    });

    it("PUT /model-config successfully updates model configuration and logs audit action", async () => {
      const auditSpy = trackSpy(
        spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue(undefined as never)
      );

      trackSpy(spyOn(db, "select")).mockReturnValue({
        from: () => ({
          where: () => ({ limit: async () => [{ id: testRepoId }] }),
        }),
      } as never);

      trackSpy(spyOn(db, "insert")).mockReturnValue({
        values: () => ({
          onConflictDoUpdate: () => ({
            returning: async () => [
              {
                id: "m1111111-1111-1111-1111-111111111111",
                repoId: testRepoId,
                provider: "anthropic",
                modelName: "claude-3-5-sonnet-20240620",
                isDefault: true,
              },
            ],
          }),
        }),
      } as never);

      trackSpy(spyOn(db, "update")).mockReturnValue({
        set: () => ({
          where: async () => undefined,
        }),
      } as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/model-config`,
        {
          method: "PUT",
          body: JSON.stringify({
            provider: "anthropic",
            modelName: "claude-3-5-sonnet-20240620",
            isDefault: true,
          }),
        }
      );

      const res = await modelPut(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.config.modelName).toBe("claude-3-5-sonnet-20240620");
      expect(auditSpy).toHaveBeenCalledTimes(1);
    });
  });
});
