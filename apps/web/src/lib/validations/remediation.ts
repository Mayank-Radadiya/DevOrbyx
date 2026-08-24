import { z } from "zod";
import type { RemediationTaskStatus, GuardrailLogSeverity } from "@/db";

/**
 * Task 115 — Agentic Auto-Remediation Validation Schemas.
 */

export const createRemediationTriggerSchema = z.object({
  guardrailLogId: z.string().uuid("Invalid guardrail log ID format"),
});

export type CreateRemediationTriggerInput = z.infer<typeof createRemediationTriggerSchema>;

export const remediationTasksQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(100).default(50),
  status: z.enum(["pending", "generating", "committed", "failed"]).optional(),
});

export type RemediationTasksQueryInput = z.infer<typeof remediationTasksQuerySchema>;

export interface RemediationTaskViolationInfo {
  id: string;
  filePath?: string | null;
  severity: GuardrailLogSeverity;
  message?: string | null;
  pullRequestNumber?: number | null;
  guardrailName?: string | null;
  guardrailId?: string | null;
}

export interface RemediationTaskItem {
  id: string;
  orgId: string;
  repoId: string;
  guardrailLogId: string;
  status: RemediationTaskStatus;
  prUrl?: string | null;
  prNumber?: number | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
  violation?: RemediationTaskViolationInfo | null;
}
