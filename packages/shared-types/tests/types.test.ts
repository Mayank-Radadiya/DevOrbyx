import { describe, expect, it } from "bun:test";
import {
  EmbeddingMetadataSchema,
  GuardrailSeveritySchema,
  IssueDifficultySchema,
  IssueTriageResultSchema,
  ModelParametersPayloadSchema,
  PlanEditHistoryItemSchema,
  PlanPayloadSchema,
  RagChunkPayloadSchema,
  validateEmbeddingMetadata,
  validateIssueTriageResult,
  validateModelParameters,
  validatePlanEditHistory,
  validatePlanPayload,
  validateRagChunks,
} from "../src";

describe("@devorbyx/shared-types validation suite", () => {
  it("exports valid Zod schemas", () => {
    expect(PlanPayloadSchema).toBeDefined();
    expect(PlanEditHistoryItemSchema).toBeDefined();
    expect(RagChunkPayloadSchema).toBeDefined();
    expect(ModelParametersPayloadSchema).toBeDefined();
    expect(EmbeddingMetadataSchema).toBeDefined();
    expect(IssueDifficultySchema).toBeDefined();
    expect(IssueTriageResultSchema).toBeDefined();
    expect(GuardrailSeveritySchema).toBeDefined();
    expect(GuardrailSeveritySchema.safeParse("info").success).toBe(true);
    expect(GuardrailSeveritySchema.safeParse("warning").success).toBe(true);
    expect(GuardrailSeveritySchema.safeParse("strict").success).toBe(true);
    expect(GuardrailSeveritySchema.safeParse("critical").success).toBe(false);
  });

  it("validates valid PlanPayload and rejects malformed payload", () => {
    const validPlan = {
      summary: "Add PostgreSQL triggers and connection pooling",
      steps: [
        {
          id: "step-1",
          description: "Update migration scripts",
          files: ["packages/db/src/migrations/0016_triggers.sql"],
          status: "completed" as const,
          estimatedCost: 0.002,
        },
      ],
      riskAssessment: {
        blastRadius: "medium" as const,
        modifiedFilesCount: 3,
        criticalFilesCount: 1,
      },
      confidence: 0.98,
    };

    const parsed = validatePlanPayload(validPlan);
    expect(parsed.summary).toBe(validPlan.summary);
    expect(parsed.steps.length).toBe(1);

    expect(() => {
      validatePlanPayload({
        summary: 123, // invalid
        steps: "not-an-array",
      });
    }).toThrow();
  });

  it("validates PlanEditHistoryItemSchema", () => {
    const validHistory = [
      {
        timestamp: new Date().toISOString(),
        editorUserId: "00000000-0000-0000-0000-000000000001",
        comment: "Reordered step 2 to avoid lock contention",
        changes: [
          {
            action: "reorder" as const,
            stepId: "step-2",
          },
        ],
      },
    ];

    const parsed = validatePlanEditHistory(validHistory);
    expect(parsed.length).toBe(1);
    expect(parsed[0].changes[0].action).toBe("reorder");
  });

  it("validates RagChunkPayloadSchema", () => {
    const chunks = [
      {
        chunkId: "chk_101",
        filePath: "apps/web/src/app/page.tsx",
        similarity: 0.92,
        content: "export default function Home() { ... }",
        startLine: 1,
        endLine: 45,
      },
    ];

    const parsed = validateRagChunks(chunks);
    expect(parsed.length).toBe(1);
    expect(parsed[0].similarity).toBe(0.92);
  });

  it("validates ModelParametersPayloadSchema", () => {
    const validParams = {
      model: "claude-3-7-sonnet",
      temperature: 0.7,
      maxTokens: 8192,
      topP: 0.95,
      frequencyPenalty: 0.1,
    };

    const parsed = validateModelParameters(validParams);
    expect(parsed.temperature).toBe(0.7);
    expect(parsed.maxTokens).toBe(8192);
  });

  it("validates EmbeddingMetadataSchema", () => {
    const validMeta = {
      branch: "main",
      commitSha: "a1b2c3d4e5f67890123456789012345678901234",
      language: "typescript",
      tokenCount: 512,
      author: "octocat",
      custom: { framework: "nextjs" },
    };

    const parsed = validateEmbeddingMetadata(validMeta);
    expect(parsed.language).toBe("typescript");
    expect(parsed.tokenCount).toBe(512);
  });

  it("validates IssueTriageResultSchema and rejects invalid values", () => {
    const validTriage = {
      classification: "bug" as const,
      type: "bug" as const,
      difficulty: "easy" as const,
      confidence: 0.92,
      suggested_labels: ["bug", "backend"],
      priority: "high" as const,
      missing_information: [],
      initial_response: "Thanks for reporting this bug.",
      potential_culprit_files: ["apps/api/app/main.py"],
      likely_files: ["apps/api/app/main.py"],
    };

    const parsed = validateIssueTriageResult(validTriage);
    expect(parsed.classification).toBe("bug");
    expect(parsed.type).toBe("bug");
    expect(parsed.difficulty).toBe("easy");
    expect(parsed.confidence).toBe(0.92);
    expect(parsed.priority).toBe("high");
    expect(parsed.suggested_labels.length).toBe(2);
    expect(parsed.potential_culprit_files[0]).toBe("apps/api/app/main.py");
    expect(parsed.likely_files?.[0]).toBe("apps/api/app/main.py");

    expect(() => {
      validateIssueTriageResult({
        classification: "invalid_type",
        priority: "super_high",
        suggested_labels: "not-an-array",
      });
    }).toThrow();

    expect(() => {
      validateIssueTriageResult({
        classification: "bug",
        priority: "high",
        initial_response: "Valid response",
        confidence: 1.5, // > 1.0 invalid
      });
    }).toThrow();
  });
});
