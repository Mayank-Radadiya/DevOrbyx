export * from "./local-scan";
export * from "./config";

import { z } from "zod";

/**
 * Shared TypeScript type definitions and Zod validation schemas for DevOrbit.
 * Used across @devorbyx/web, @devorbyx/db, @devorbyx/sse-relay, and backend services.
 */

// ==============================================================================
// 1. Core Health & System Types
// ==============================================================================

export interface HealthResponse {
  status: "ok" | "error" | "healthy_fallback";
  service?: string;
  timestamp?: string;
  redis?: string;
  environment?: string;
  details?: Record<string, unknown>;
}

export type RunStatus =
  | "queued"
  | "plan_generating"
  | "plan_generated"
  | "gate_a_checking"
  | "auto_rejected"
  | "awaiting_approval"
  | "rejected"
  | "approved"
  | "sandbox_provisioning"
  | "executing"
  | "paused_budget_exceeded"
  | "gate_b_checking"
  | "paused_rogue_agent_rollback"
  | "paused_awaiting_clarification"
  | "paused_conflict_handoff"
  | "testing"
  | "test_failed"
  | "pr_opening"
  | "pr_opened"
  | "sandbox_teardown"
  | "completed"
  | "cancelled"
  | "human_takeover";

export const GuardrailSeveritySchema = z.enum(["info", "warning", "strict"]);
export type GuardrailSeverity = z.infer<typeof GuardrailSeveritySchema>;

export const IssueDifficultySchema = z.enum(["easy", "medium", "hard"]);
export type IssueDifficulty = z.infer<typeof IssueDifficultySchema>;

export const IssueTypeSchema = z.enum(["bug", "feature", "docs", "chore", "other"]);
export type IssueType = z.infer<typeof IssueTypeSchema>;

export const IssueTriageResultSchema = z
  .object({
    classification: z.enum(["bug", "feature_request", "question", "spam", "other"]),
    type: IssueTypeSchema.optional(),
    difficulty: IssueDifficultySchema.optional(),
    confidence: z.number().min(0).max(1).optional(),
    suggested_labels: z.array(z.string()).default([]),
    priority: z.enum(["low", "medium", "high", "critical"]),
    missing_information: z.array(z.string()).default([]),
    initial_response: z.string(),
    potential_culprit_files: z.array(z.string()).default([]),
    likely_files: z.array(z.string()).optional().default([]),
  })
  .passthrough();

export type IssueTriageResult = z.infer<typeof IssueTriageResultSchema>;

export interface AgentEvent {
  id: string;
  run_id: string;
  timestamp: string;
  event_type: string;
  summary_text: string;
  actor_id?: string | null;
  cost_delta?: number;
}

export interface SSEMessage<T = unknown> {
  event: string;
  data: T;
  timestamp: string;
}

// ==============================================================================
// 2. Structured JSONB Schemas & Runtime Validators (Check 6 Remediation)
// ==============================================================================

// --- Plan Payload Schema (runs.plan) ---
export const PlanStepSchema = z.object({
  id: z.string(),
  description: z.string(),
  files: z.array(z.string()).default([]),
  estimatedCost: z.number().optional(),
  status: z
    .enum(["pending", "running", "completed", "failed", "skipped"])
    .optional()
    .default("pending"),
});
export type PlanStep = z.infer<typeof PlanStepSchema>;

export const PlanRiskAssessmentSchema = z.object({
  blastRadius: z.enum(["low", "medium", "high"]),
  modifiedFilesCount: z.number().nonnegative(),
  criticalFilesCount: z.number().nonnegative(),
});
export type PlanRiskAssessment = z.infer<typeof PlanRiskAssessmentSchema>;

export const PlanPayloadSchema = z.object({
  summary: z.string(),
  steps: z.array(PlanStepSchema),
  riskAssessment: PlanRiskAssessmentSchema.optional(),
  confidence: z.number().min(0).max(1).optional(),
  // Task 67: always-populated testing strategy + scope estimates
  testingStrategy: z.string().default(""),
  estimatedTotalFiles: z.number().int().nonnegative().default(0),
  estimatedTotalLines: z.number().int().nonnegative().default(0),
});
export type PlanPayload = z.infer<typeof PlanPayloadSchema>;

// --- Plan Edit History Schema (runs.plan_edit_history) ---
export const PlanEditChangeItemSchema = z.object({
  action: z.enum(["add_step", "remove_step", "modify_step", "reorder"]),
  stepId: z.string().optional(),
  details: z.record(z.unknown()).optional(),
});
export type PlanEditChangeItem = z.infer<typeof PlanEditChangeItemSchema>;

export const PlanEditHistoryItemSchema = z.object({
  timestamp: z.string(),
  editorUserId: z.string(),
  comment: z.string().optional(),
  changes: z.array(PlanEditChangeItemSchema),
});
export type PlanEditHistoryItem = z.infer<typeof PlanEditHistoryItemSchema>;

// --- Preflight Review Finding Schema (runs.preflight_review, Task 182) ---
export const PreflightFindingSchema = z
  .object({
    category: z.enum(["style", "convention", "potential_issue"]),
    message: z.string(),
    file_path: z.string().optional(),
    line_number: z.number().int().positive().optional(),
  })
  .passthrough();
export type PreflightFinding = z.infer<typeof PreflightFindingSchema>;

// --- RAG Chunk Payload Schema (run_snapshots.retrieved_rag_chunks) ---
export const RagChunkPayloadSchema = z
  .object({
    chunkId: z.string().optional(),
    filePath: z.string().optional(),
    similarity: z.number().optional(),
    content: z.string().optional(),
    startLine: z.number().int().positive().optional(),
    endLine: z.number().int().positive().optional(),
  })
  .passthrough();
export type RagChunkPayload = z.infer<typeof RagChunkPayloadSchema>;

// --- Model Parameters Payload Schema (run_snapshots.model_parameters) ---
export const ModelParametersPayloadSchema = z
  .object({
    model: z.string().optional(),
    temperature: z.number().min(0).max(2).optional().default(0),
    maxTokens: z.number().int().positive().optional(),
    topP: z.number().min(0).max(1).optional(),
    frequencyPenalty: z.number().optional(),
    presencePenalty: z.number().optional(),
    top_p: z.number().optional(),
    max_tokens: z.number().optional(),
    presence_penalty: z.number().optional(),
    frequency_penalty: z.number().optional(),
  })
  .passthrough();
export type ModelParametersPayload = z.infer<typeof ModelParametersPayloadSchema>;

// --- Embedding Metadata Schema (embeddings.metadata) ---
export const EmbeddingMetadataSchema = z
  .object({
    branch: z.string().optional(),
    commitSha: z.string().optional(),
    language: z.string().optional(),
    tokenCount: z.number().int().nonnegative().optional(),
    startLine: z.number().optional(),
    endLine: z.number().optional(),
    issueNumber: z.number().optional(),
    prNumber: z.number().optional(),
    author: z.string().optional(),
    custom: z.record(z.unknown()).optional(),
  })
  .passthrough();
export type EmbeddingMetadata = z.infer<typeof EmbeddingMetadataSchema>;

// ==============================================================================
// 3. Standardized API Error Types (Task 151)
// ==============================================================================

export const StandardApiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
  requestId: z.string().optional(),
  correlation_id: z.string().optional(),
});
export type StandardApiError = z.infer<typeof StandardApiErrorSchema>;

export const StandardApiErrorResponseSchema = z.object({
  error: StandardApiErrorSchema,
});
export type StandardApiErrorResponse = z.infer<typeof StandardApiErrorResponseSchema>;
