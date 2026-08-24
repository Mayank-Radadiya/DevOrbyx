import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { db } from "../src/db";
import {
  logGuardrailViolation,
  logGuardrailViolations,
  redactSensitivePatterns,
  normalizeSeverity,
} from "../src/lib/security/guardrail-logger";
import * as auditLoggerModule from "../src/lib/audit-logger";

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
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testGuardrailId = "d1111111-1111-1111-1111-111111111111";

describe("Task 94: Security Guardrail Logger Suite", () => {
  let logAuditActionSpy: ReturnType<typeof spyOn>;
  let insertSpy: ReturnType<typeof spyOn> | null = null;

  beforeEach(() => {
    logAuditActionSpy = spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({
      success: true,
      id: "audit-entry-uuid",
    });
  });

  afterEach(() => {
    logAuditActionSpy.mockRestore();
    insertSpy?.mockRestore();
    insertSpy = null;
  });

  describe("PII & Secret Redaction (redactSensitivePatterns)", () => {
    it("preserves safe non-sensitive messages and file paths", () => {
      const msg = "Function exceeds max line count limit of 50 lines.";
      expect(redactSensitivePatterns(msg)).toBe(msg);

      const path = "src/components/button.tsx";
      expect(redactSensitivePatterns(path)).toBe(path);
    });

    it("redacts common high-entropy credentials, tokens, and keys", () => {
      const snippet = `
        const githubToken = "ghp_1234567890abcdef1234567890abcdef1234";
        const openAiKey = "sk-1234567890abcdef1234567890abcdef";
        const stripeKey = "sk_live_1234567890abcdef12345678";
        const bearer = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.doNotLeakThisSignature";
        const userPassword = "SuperSecretPassword123!";
      `;

      const sanitized = redactSensitivePatterns(snippet);
      expect(sanitized).not.toContain("ghp_1234567890abcdef1234567890abcdef1234");
      expect(sanitized).not.toContain("sk-1234567890abcdef1234567890abcdef");
      expect(sanitized).not.toContain("sk_live_1234567890abcdef12345678");
      expect(sanitized).not.toContain("SuperSecretPassword123!");
      expect(sanitized).toContain("[REDACTED]");
    });

    it("truncates excessively long messages over 4000 characters", () => {
      const longMessage = "Violation: ".concat("a".repeat(5000));
      const sanitized = redactSensitivePatterns(longMessage);
      expect(sanitized.length).toBeLessThan(4100);
      expect(sanitized.endsWith("... [TRUNCATED]")).toBe(true);
    });

    it("gracefully handles null and undefined inputs", () => {
      expect(redactSensitivePatterns(null)).toBe("");
      expect(redactSensitivePatterns(undefined)).toBe("");
    });
  });

  describe("Severity Normalization (normalizeSeverity)", () => {
    it("normalizes strict to critical and handles casing", () => {
      expect(normalizeSeverity("strict")).toBe("critical");
      expect(normalizeSeverity("STRICT")).toBe("critical");
      expect(normalizeSeverity("critical")).toBe("critical");
      expect(normalizeSeverity("CRITICAL")).toBe("critical");
      expect(normalizeSeverity("info")).toBe("info");
      expect(normalizeSeverity("INFO")).toBe("info");
      expect(normalizeSeverity("warning")).toBe("warning");
      expect(normalizeSeverity("WARNING")).toBe("warning");
      expect(normalizeSeverity(undefined)).toBe("warning");
      expect(normalizeSeverity("unknown")).toBe("warning");
    });
  });

  describe("Single Violation Logging (logGuardrailViolation)", () => {
    it("successfully inserts guardrail log and triggers audit action event", async () => {
      let capturedInsertValues: any = null;

      insertSpy = spyOn(dbMock, "insert").mockReturnValue({
        values: (vals: unknown) => {
          capturedInsertValues = vals;
          return {
            returning: async () => [{ id: "guardrail_log_uuid_100" }],
          };
        },
      });

      const result = await logGuardrailViolation({
        orgId: testOrgId,
        repoId: testRepoId,
        guardrailId: testGuardrailId,
        pullRequestNumber: 42,
        filePath: "src/auth/token.ts",
        severity: "strict",
        message: "Found hardcoded password: 'MySuperPassword123' in token generator",
        metadata: { line: 15 },
      });

      expect(result.success).toBe(true);
      expect(result.id).toBe("guardrail_log_uuid_100");

      // Verify DB row
      expect(capturedInsertValues).toBeDefined();
      expect(capturedInsertValues.orgId).toBe(testOrgId);
      expect(capturedInsertValues.repoId).toBe(testRepoId);
      expect(capturedInsertValues.guardrailId).toBe(testGuardrailId);
      expect(capturedInsertValues.pullRequestNumber).toBe(42);
      expect(capturedInsertValues.filePath).toBe("src/auth/token.ts");
      expect(capturedInsertValues.severity).toBe("critical"); // Normalized from strict
      expect(capturedInsertValues.message).not.toContain("MySuperPassword123");
      expect(capturedInsertValues.message).toContain("[REDACTED]");

      // Verify Audit Log Trigger
      expect(logAuditActionSpy).toHaveBeenCalledTimes(1);
      expect(logAuditActionSpy).toHaveBeenCalledWith({
        orgId: testOrgId,
        actorId: null,
        action: "guardrail.violation_detected",
        targetType: "guardrail",
        targetId: testGuardrailId,
        metadata: {
          repoId: testRepoId,
          pullRequestNumber: 42,
          filePath: "src/auth/token.ts",
          severity: "critical",
          message: capturedInsertValues.message,
          guardrailLogId: "guardrail_log_uuid_100",
          line: 15,
        },
      });
    });

    it("The Silent Failure Test: handles database errors gracefully without throwing", async () => {
      const consoleErrorSpy = spyOn(console, "error").mockImplementation(() => {});

      insertSpy = spyOn(dbMock, "insert").mockImplementation(() => {
        throw new Error("DB connection failure during guardrail log insert");
      });

      let thrownError: unknown = null;
      let result: { success: boolean; id?: string; error?: unknown } | undefined;

      try {
        result = await logGuardrailViolation({
          orgId: testOrgId,
          repoId: testRepoId,
          guardrailId: testGuardrailId,
          pullRequestNumber: 99,
          filePath: "src/index.ts",
          severity: "warning",
          message: "Potential bug",
        });
      } catch (err) {
        thrownError = err;
      }

      expect(thrownError).toBeNull();
      expect(result).toBeDefined();
      expect(result?.success).toBe(false);
      expect(consoleErrorSpy).toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });
  });

  describe("High-Volume Bulk Violations (logGuardrailViolations)", () => {
    it("handles 50+ violations efficiently in chunked batches", async () => {
      const capturedChunks: any[] = [];

      insertSpy = spyOn(dbMock, "insert").mockImplementation(
        () =>
          ({
            values: (vals: unknown[]) => {
              capturedChunks.push(vals);
              return {
                returning: async () =>
                  vals.map((_, idx) => ({ id: `log_id_${capturedChunks.length}_${idx}` })),
              };
            },
          }) as any
      );

      const bulkViolations = Array.from({ length: 65 }, (_, i) => ({
        orgId: testOrgId,
        repoId: testRepoId,
        guardrailId: testGuardrailId,
        pullRequestNumber: 123,
        filePath: `src/file_${i}.ts`,
        severity: i % 2 === 0 ? "critical" : "warning",
        message: `Violation #${i} detected: secret_key="sec_${i}"`,
      }));

      const res = await logGuardrailViolations(bulkViolations);

      expect(res.success).toBe(true);
      expect(res.count).toBe(65);
      expect(capturedChunks.length).toBe(2); // 50 in first batch, 15 in second batch
      expect(capturedChunks[0].length).toBe(50);
      expect(capturedChunks[1].length).toBe(15);

      // Audit logs triggered for the violations
      expect(logAuditActionSpy).toHaveBeenCalledTimes(65);
    });

    it("returns zero count gracefully for empty array inputs", async () => {
      const res = await logGuardrailViolations([]);
      expect(res.success).toBe(true);
      expect(res.count).toBe(0);
      expect(logAuditActionSpy).not.toHaveBeenCalled();
    });
  });
});
