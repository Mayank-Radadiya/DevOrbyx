import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  GET as listDestinations,
  POST as createDestinationPost,
} from "../src/app/api/orgs/[orgId]/audit-destinations/route";
import {
  DELETE as deleteDestinationDelete,
  PATCH as patchDestinationPatch,
} from "../src/app/api/orgs/[orgId]/audit-destinations/[destinationId]/route";
import { auth } from "../src/lib/auth";
import * as auditLoggerModule from "../src/lib/audit-logger";
import { decrypt } from "../src/lib/encryption";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testDestId = "e1111111-1111-1111-1111-111111111111";

const mockAuthUser = {
  id: testUserId,
  email: "owner@devorbit.com",
  name: "org-owner",
  avatarUrl: "https://github.com/owner.png",
  githubId: "11111111",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_audit_streaming_test_123",
  userId: testUserId,
  token: "valid_audit_streaming_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "AuditStreaming-Tester/1.0",
};

const dbClient = db as unknown as {
  select: (...args: unknown[]) => unknown;
  insert: (table?: unknown) => unknown;
  update: (table?: unknown) => unknown;
  delete: (table?: unknown) => unknown;
};

describe("Audit Log Streaming API Routes (/api/orgs/[orgId]/audit-destinations)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let auditLoggerSpy: ReturnType<typeof spyOn> | null = null;
  let selectSpy: ReturnType<typeof spyOn> | null = null;
  let insertSpy: ReturnType<typeof spyOn> | null = null;
  let updateSpy: ReturnType<typeof spyOn> | null = null;
  let deleteSpy: ReturnType<typeof spyOn> | null = null;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    auditLoggerSpy = spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({
      success: true,
      id: "audit-entry-uuid",
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    auditLoggerSpy?.mockRestore();
    selectSpy?.mockRestore();
    insertSpy?.mockRestore();
    updateSpy?.mockRestore();
    deleteSpy?.mockRestore();
    auditLoggerSpy = null;
    selectSpy = null;
    insertSpy = null;
    updateSpy = null;
    deleteSpy = null;
  });

  describe("Authentication & RBAC Enforcement", () => {
    it("returns 401 Unauthorized if request has no active session", async () => {
      getSessionSpy.mockResolvedValueOnce(null);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-destinations`);
      const res = await listDestinations(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.error).toContain("Unauthorized");
    });

    it("returns 403 Forbidden if user has maintainer role (owners only)", async () => {
      selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
        if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]),
              }),
            }),
          };
        }
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ plan: "enterprise" }]),
            }),
          }),
        };
      }) as never);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-destinations`);
      const res = await listDestinations(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(403);
    });

    it("returns 403 Forbidden if user has viewer role", async () => {
      selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
        if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ orgId: testOrgId, role: "viewer" }]),
              }),
            }),
          };
        }
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([]),
            }),
          }),
        };
      }) as never);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-destinations`);
      const res = await listDestinations(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(403);
    });
  });

  describe("Enterprise Tier Enforcement", () => {
    it("returns 402 Payment Required for free plan organizations", async () => {
      selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
        if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ orgId: testOrgId, role: "owner" }]),
              }),
            }),
          };
        }
        // Org plan query
        if (fields && typeof fields === "object" && "plan" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ plan: "free" }]),
              }),
            }),
          };
        }
        return { from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) };
      }) as never);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-destinations`);
      const res = await listDestinations(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(402);
      const body = await res.json();
      expect(body.error).toContain("requires an Enterprise subscription");
      expect(body.code).toBe("ENTERPRISE_PLAN_REQUIRED");
    });

    it("returns 402 Payment Required for pro plan organizations on POST", async () => {
      selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
        if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ orgId: testOrgId, role: "owner" }]),
              }),
            }),
          };
        }
        if (fields && typeof fields === "object" && "plan" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ plan: "pro" }]),
              }),
            }),
          };
        }
        return { from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) };
      }) as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/audit-destinations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: "datadog",
            endpointUrl: "https://http-intake.logs.datadoghq.com/api/v2/logs",
            authToken: "dd-api-key-test-12345",
          }),
        }
      );

      const res = await createDestinationPost(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(402);
    });
  });

  describe("The Encryption Guarantee Test (POST & Database Interception)", () => {
    let originalEncryptionKey: string | undefined;

    beforeEach(() => {
      originalEncryptionKey = process.env.ENCRYPTION_KEY;
      process.env.ENCRYPTION_KEY = "audit-destination-test-encryption-key";
    });

    afterEach(() => {
      if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
      else process.env.ENCRYPTION_KEY = originalEncryptionKey;
    });

    it("intercepts and encrypts auth_token at rest with AES-256-GCM before DB persistence", async () => {
      let capturedInsertValues: Record<string, unknown> | null = null;
      const rawSecretToken = "super_secret_splunk_token";

      selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
        if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ orgId: testOrgId, role: "owner" }]),
              }),
            }),
          };
        }
        if (fields && typeof fields === "object" && "plan" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ plan: "enterprise" }]),
              }),
            }),
          };
        }
        return { from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) };
      }) as never);

      insertSpy = spyOn(dbClient, "insert").mockImplementation((() => ({
        values: (vals: Record<string, unknown>) => {
          capturedInsertValues = vals;
          return {
            returning: () =>
              Promise.resolve([
                {
                  id: testDestId,
                  orgId: testOrgId,
                  provider: vals.provider,
                  endpointUrl: vals.endpointUrl,
                  authToken: vals.authToken,
                  isActive: vals.isActive,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                },
              ]),
          };
        },
      })) as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/audit-destinations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: "splunk",
            endpointUrl: "https://splunk-hec.example.com:8088/services/collector/event",
            authToken: rawSecretToken,
          }),
        }
      );

      const res = await createDestinationPost(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(201);
      const resBody = await res.json();

      // 1. The token in the API response MUST be masked
      expect(resBody.authToken).toBe("••••••••");
      expect(resBody.authToken).not.toBe(rawSecretToken);
      expect(resBody.authToken).not.toContain(rawSecretToken);

      // 2. The raw value sent to the database table MUST NOT be plaintext
      expect(capturedInsertValues).not.toBeNull();
      const rawDbToken = capturedInsertValues!.authToken as string;
      expect(rawDbToken).toBeDefined();
      expect(rawDbToken).not.toBe(rawSecretToken);
      expect(rawDbToken).not.toContain(rawSecretToken);

      // 3. The raw value MUST be in AES-256-GCM format and decrypt cleanly back to rawSecretToken
      const decryptedSecret = decrypt(rawDbToken);
      expect(decryptedSecret).toBe(rawSecretToken);

      // 4. Audit trail action was recorded
      expect(auditLoggerSpy).toHaveBeenCalled();
    });
  });

  describe("Listing Destinations (GET)", () => {
    it("returns 200 with list of destinations with masked tokens for enterprise owners", async () => {
      const mockDestinations = [
        {
          id: testDestId,
          orgId: testOrgId,
          provider: "datadog",
          endpointUrl: "https://http-intake.logs.datadoghq.com/api/v2/logs",
          authToken: "encrypted_datadog_token_value",
          isActive: true,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        },
      ];

      selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
        if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ orgId: testOrgId, role: "owner" }]),
              }),
            }),
          };
        }
        if (fields && typeof fields === "object" && "plan" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ plan: "enterprise" }]),
              }),
            }),
          };
        }
        return {
          from: () => ({
            where: () => ({
              orderBy: () => Promise.resolve(mockDestinations),
            }),
          }),
        };
      }) as never);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-destinations`);
      const res = await listDestinations(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBe(1);
      expect(body[0].provider).toBe("datadog");
      expect(body[0].authToken).toBe("••••••••");
      expect(body[0].authToken).not.toBe("encrypted_datadog_token_value");
    });
  });

  describe("Deleting Destinations (DELETE)", () => {
    it("deletes the destination and records an audit log", async () => {
      selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
        if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ orgId: testOrgId, role: "owner" }]),
              }),
            }),
          };
        }
        if (fields && typeof fields === "object" && "plan" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ plan: "enterprise" }]),
              }),
            }),
          };
        }
        return {
          from: () => ({
            where: () => ({
              limit: () =>
                Promise.resolve([
                  {
                    id: testDestId,
                    provider: "custom_webhook",
                    endpointUrl: "https://siem.corp.internal/events",
                  },
                ]),
            }),
          }),
        };
      }) as never);

      deleteSpy = spyOn(dbClient, "delete").mockImplementation((() => ({
        where: () => Promise.resolve(),
      })) as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/audit-destinations/${testDestId}`,
        { method: "DELETE" }
      );
      const res = await deleteDestinationDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, destinationId: testDestId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(auditLoggerSpy).toHaveBeenCalled();
    });
  });

  describe("Updating / Toggling Destinations (PATCH)", () => {
    it("toggles isActive status and returns updated masked destination", async () => {
      selectSpy = spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
        if (fields && typeof fields === "object" && "role" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ orgId: testOrgId, role: "owner" }]),
              }),
            }),
          };
        }
        if (fields && typeof fields === "object" && "plan" in (fields as Record<string, unknown>)) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ plan: "enterprise" }]),
              }),
            }),
          };
        }
        return {
          from: () => ({
            where: () => ({
              limit: () =>
                Promise.resolve([
                  {
                    id: testDestId,
                    orgId: testOrgId,
                    provider: "datadog",
                    endpointUrl: "https://http-intake.logs.datadoghq.com/api/v2/logs",
                    authToken: "encrypted_token",
                    isActive: true,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                  },
                ]),
            }),
          }),
        };
      }) as never);

      updateSpy = spyOn(dbClient, "update").mockImplementation((() => ({
        set: (vals: Record<string, unknown>) => ({
          where: () => ({
            returning: () =>
              Promise.resolve([
                {
                  id: testDestId,
                  orgId: testOrgId,
                  provider: "datadog",
                  endpointUrl: "https://http-intake.logs.datadoghq.com/api/v2/logs",
                  authToken: "encrypted_token",
                  isActive: vals.isActive,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                },
              ]),
          }),
        }),
      })) as never);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/audit-destinations/${testDestId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isActive: false }),
        }
      );

      const res = await patchDestinationPatch(req, {
        params: Promise.resolve({ orgId: testOrgId, destinationId: testDestId }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.isActive).toBe(false);
      expect(body.authToken).toBe("••••••••");
    });
  });
});
