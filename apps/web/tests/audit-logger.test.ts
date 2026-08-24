import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { db } from "../src/db";
import { logAuditAction, sanitizeAuditMetadata } from "../src/lib/audit-logger";

type MockInsertChain = {
  values: (vals: unknown) => {
    returning: (fields?: unknown) => Promise<Array<{ id: string }>>;
  };
};

type MockDbClient = {
  insert: (table?: unknown) => MockInsertChain;
};

const dbMock = db as unknown as MockDbClient;
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testUserId = "a1111111-1111-1111-1111-111111111111";

describe("Task 79: Organization Audit Logger Utility Suite", () => {
  describe("Metadata Sanitization (sanitizeAuditMetadata)", () => {
    it("preserves safe non-sensitive properties", () => {
      const input = {
        role: "maintainer",
        previousRole: "contributor",
        fullName: "octo-org/sample-repo",
        active: true,
        count: 5,
      };

      const result = sanitizeAuditMetadata(input);
      expect(result).toEqual({
        role: "maintainer",
        previousRole: "contributor",
        fullName: "octo-org/sample-repo",
        active: true,
        count: 5,
      });
    });

    it("redacts sensitive fields matching security patterns", () => {
      const input = {
        action: "role_update",
        token: "secret_ghp_1234567890abcdef",
        password: "SuperSecretPassword123!",
        apiKey: "api_key_live_9999",
        stripe_secret: "sk_live_12345",
        authorization: "Bearer eyJhbGciOiJIUzI1NiIsIn...",
        clientSecret: "client_sec_123",
        creditCard: "4111-2222-3333-4444",
        nested: {
          accessToken: "nested_token_123",
          normalField: "safe-value",
        },
      };

      const result = sanitizeAuditMetadata(input);
      expect(result).toEqual({
        action: "role_update",
        token: "[REDACTED]",
        password: "[REDACTED]",
        apiKey: "[REDACTED]",
        stripe_secret: "[REDACTED]",
        authorization: "[REDACTED]",
        clientSecret: "[REDACTED]",
        creditCard: "[REDACTED]",
        nested: {
          accessToken: "[REDACTED]",
          normalField: "safe-value",
        },
      });
    });

    it("sanitizes arrays containing nested objects", () => {
      const input = {
        items: [
          { name: "rule1", secretKey: "sec123" },
          { name: "rule2", publicNote: "safe" },
        ],
      };

      const result = sanitizeAuditMetadata(input);
      expect(result).toEqual({
        items: [
          { name: "rule1", secretKey: "[REDACTED]" },
          { name: "rule2", publicNote: "safe" },
        ],
      });
    });

    it("truncates excessively long string values to prevent JSONB bloating", () => {
      const largeString = "a".repeat(3000);
      const input = { diff: largeString };

      const result = sanitizeAuditMetadata(input);
      expect(typeof result?.diff).toBe("string");
      expect((result?.diff as string).length).toBeLessThan(2100);
      expect((result?.diff as string).endsWith("... [TRUNCATED]")).toBe(true);
    });

    it("returns null for non-object, primitive, or array root inputs", () => {
      expect(sanitizeAuditMetadata(null)).toBeNull();
      expect(sanitizeAuditMetadata(undefined)).toBeNull();
      expect(sanitizeAuditMetadata("string")).toBeNull();
      expect(sanitizeAuditMetadata(123)).toBeNull();
      expect(sanitizeAuditMetadata([1, 2, 3])).toBeNull();
    });
  });

  describe("Audit Action Logging (logAuditAction)", () => {
    let insertSpy: ReturnType<typeof spyOn> | null = null;

    afterEach(() => {
      insertSpy?.mockRestore();
      insertSpy = null;
    });

    it("The Silent Failure Test: gracefully catches database errors, logs to console, and resolves without throwing", async () => {
      const consoleErrorSpy = spyOn(console, "error").mockImplementation(() => {});

      insertSpy = spyOn(dbMock, "insert").mockImplementation(() => {
        throw new Error("FATAL: database connection deadlocked or table locked");
      });

      let thrownError: unknown = null;
      let result: { success: boolean; id?: string; error?: unknown } | undefined;

      try {
        result = await logAuditAction({
          orgId: testOrgId,
          actorId: testUserId,
          action: "member.role_updated",
          targetType: "user",
          targetId: "target-user-id",
          metadata: { role: "maintainer" },
        });
      } catch (err) {
        thrownError = err;
      }

      // Assertions proving it won't crash the main user transaction
      expect(thrownError).toBeNull();
      expect(result).toBeDefined();
      expect(result?.success).toBe(false);
      expect(result?.error).toBeDefined();
      expect(consoleErrorSpy).toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });

    it("successfully inserts audit log row with sanitized metadata and user actor", async () => {
      let capturedValues: any = null;

      insertSpy = spyOn(dbMock, "insert").mockReturnValue({
        values: (vals: unknown) => {
          capturedValues = vals as Record<string, unknown>;
          return {
            returning: async () => [{ id: "audit_entry_123" }],
          };
        },
      });

      const result = await logAuditAction({
        orgId: testOrgId,
        actorId: testUserId,
        action: "member.invited",
        targetType: "user",
        targetId: "invite-123",
        metadata: {
          email: "colleague@devorbit.com",
          token: "invite_secret_token_abc",
          role: "maintainer",
        },
      });

      expect(result.success).toBe(true);
      expect(result.id).toBe("audit_entry_123");
      const logged = capturedValues as Record<string, unknown>;
      expect(logged).not.toBeNull();
      expect(logged.orgId).toBe(testOrgId);
      expect(logged.actorId).toBe(testUserId);
      expect(logged.action).toBe("member.invited");
      expect(logged.targetType).toBe("user");
      expect(logged.targetId).toBe("invite-123");

      const meta = logged.metadata as Record<string, unknown>;
      expect(meta?.email).toBe("colleague@devorbit.com");
      expect(meta?.token).toBe("[REDACTED]");
      expect(meta?.role).toBe("maintainer");
    });

    it("handles system actors with null actorId seamlessly", async () => {
      let capturedValues: any = null;

      insertSpy = spyOn(dbMock, "insert").mockReturnValue({
        values: (vals: unknown) => {
          capturedValues = vals as Record<string, unknown>;
          return {
            returning: async () => [{ id: "audit_entry_system_456" }],
          };
        },
      });

      const result = await logAuditAction({
        orgId: testOrgId,
        actorId: null,
        action: "billing.upgraded",
        targetType: "organization",
        targetId: testOrgId,
        metadata: { plan: "pro" },
      });

      expect(result.success).toBe(true);
      expect(result.id).toBe("audit_entry_system_456");
      expect(capturedValues?.actorId).toBeNull();
      expect(capturedValues?.action).toBe("billing.upgraded");
      expect(capturedValues?.targetType).toBe("organization");
    });
  });
});
