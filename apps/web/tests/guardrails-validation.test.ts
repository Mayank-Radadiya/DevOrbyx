import { describe, expect, it } from "bun:test";
import {
  createGuardrailSchema,
  updateGuardrailSchema,
  GUARDRAIL_SEVERITIES,
  GuardrailSeveritySchema,
} from "../src/lib/validations/guardrail";

describe("Guardrails Validation Schemas", () => {
  describe("GuardrailSeveritySchema & GUARDRAIL_SEVERITIES", () => {
    it("defines the 3 allowed severity levels", () => {
      expect(GUARDRAIL_SEVERITIES).toEqual(["info", "warning", "strict"]);
      expect(GuardrailSeveritySchema.safeParse("info").success).toBe(true);
      expect(GuardrailSeveritySchema.safeParse("warning").success).toBe(true);
      expect(GuardrailSeveritySchema.safeParse("strict").success).toBe(true);
      expect(GuardrailSeveritySchema.safeParse("critical").success).toBe(false);
      expect(GuardrailSeveritySchema.safeParse("high").success).toBe(false);
    });
  });

  describe("createGuardrailSchema", () => {
    const validRepoId = "11111111-1111-1111-1111-111111111111";

    it("accepts a valid global guardrail input", () => {
      const result = createGuardrailSchema.safeParse({
        name: "Enforce Conventional Commits",
        description: "Require all PR titles and commit messages to follow feat/fix/chore format.",
        severity: "warning",
        repo_id: null,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe("Enforce Conventional Commits");
        expect(result.data.severity).toBe("warning");
        expect(result.data.repo_id).toBeNull();
      }
    });

    it("accepts a valid repo-scoped strict guardrail", () => {
      const result = createGuardrailSchema.safeParse({
        name: "Zero Direct DB Mutations",
        description: "Block all PRs altering database tables without rollback migrations.",
        severity: "strict",
        repo_id: validRepoId,
        is_active: true,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.severity).toBe("strict");
        expect(result.data.repo_id).toBe(validRepoId);
        expect(result.data.is_active).toBe(true);
      }
    });

    it("accepts null repo_id", () => {
      const result = createGuardrailSchema.safeParse({
        name: "Public API Docs Required",
        description: "Remind devs to document newly exported endpoints.",
        severity: "info",
        repo_id: null,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.repo_id).toBeNull();
      }
    });

    it("rejects empty or whitespace-only name", () => {
      const emptyResult = createGuardrailSchema.safeParse({
        name: "",
        description: "Some valid description for the AI reviewer.",
        severity: "warning",
      });
      expect(emptyResult.success).toBe(false);

      const whitespaceResult = createGuardrailSchema.safeParse({
        name: "    ",
        description: "Some valid description for the AI reviewer.",
        severity: "warning",
      });
      expect(whitespaceResult.success).toBe(false);
    });

    it("rejects name longer than 255 characters", () => {
      const longName = "a".repeat(256);
      const result = createGuardrailSchema.safeParse({
        name: longName,
        description: "Valid description",
        severity: "warning",
      });
      expect(result.success).toBe(false);
    });

    it("rejects empty or whitespace-only description", () => {
      const result = createGuardrailSchema.safeParse({
        name: "Valid Name",
        description: "   ",
        severity: "warning",
      });
      expect(result.success).toBe(false);
    });

    it("rejects description longer than 2000 characters", () => {
      const longDesc = "x".repeat(2001);
      const result = createGuardrailSchema.safeParse({
        name: "Valid Name",
        description: longDesc,
        severity: "warning",
      });
      expect(result.success).toBe(false);
    });

    it("rejects invalid severity levels", () => {
      const result = createGuardrailSchema.safeParse({
        name: "Valid Name",
        description: "Valid description",
        severity: "critical",
      });
      expect(result.success).toBe(false);
    });

    it("rejects invalid repo UUID format", () => {
      const result = createGuardrailSchema.safeParse({
        name: "Valid Name",
        description: "Valid description",
        severity: "warning",
        repo_id: "not-a-uuid-1234",
      });
      expect(result.success).toBe(false);
    });
  });

  describe("updateGuardrailSchema", () => {
    it("accepts partial updates", () => {
      const nameUpdate = updateGuardrailSchema.safeParse({
        name: "Updated Guardrail Name",
      });
      expect(nameUpdate.success).toBe(true);

      const toggleUpdate = updateGuardrailSchema.safeParse({
        is_active: false,
      });
      expect(toggleUpdate.success).toBe(true);
      if (toggleUpdate.success) {
        expect(toggleUpdate.data.is_active).toBe(false);
      }

      const severityUpdate = updateGuardrailSchema.safeParse({
        severity: "strict",
      });
      expect(severityUpdate.success).toBe(true);
    });

    it("accepts clearing the repository scope to global with null", () => {
      const nullResult = updateGuardrailSchema.safeParse({
        repo_id: null,
      });
      expect(nullResult.success).toBe(true);
      if (nullResult.success) {
        expect(nullResult.data.repo_id).toBeNull();
      }
    });

    it("rejects invalid partial fields", () => {
      const invalidSeverity = updateGuardrailSchema.safeParse({
        severity: "ultra-strict",
      });
      expect(invalidSeverity.success).toBe(false);

      const invalidRepo = updateGuardrailSchema.safeParse({
        repo_id: "invalid-uuid",
      });
      expect(invalidRepo.success).toBe(false);
    });
  });
});
