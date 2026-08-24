import { z } from "zod";

export const GUARDRAIL_SEVERITIES = ["info", "warning", "strict"] as const;
export const GuardrailSeveritySchema = z.enum(GUARDRAIL_SEVERITIES);
export type GuardrailSeverity = (typeof GUARDRAIL_SEVERITIES)[number];

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const optionalRepoIdSchema = z
  .string()
  .trim()
  .regex(UUID_REGEX, "Invalid repository ID")
  .nullable()
  .optional()
  .or(z.literal("").transform(() => null));

/**
 * Zod validation schema for creating a new custom guardrail rule.
 * Ensures rules adhere to length and value boundaries.
 */
export const createGuardrailSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Guardrail name is required")
    .max(255, "Guardrail name must be 255 characters or fewer"),
  description: z
    .string()
    .trim()
    .min(1, "Description / AI instructions are required")
    .max(1000, "Description must be 1000 characters or fewer"),
  severity: GuardrailSeveritySchema,
  repo_id: optionalRepoIdSchema,
  repoId: optionalRepoIdSchema,
  is_active: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export type CreateGuardrailInput = z.infer<typeof createGuardrailSchema>;

/**
 * Zod validation schema for updating an existing guardrail rule.
 */
export const updateGuardrailSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Guardrail name is required")
    .max(255, "Guardrail name must be 255 characters or fewer")
    .optional(),
  description: z
    .string()
    .trim()
    .min(1, "Description / AI instructions are required")
    .max(1000, "Description must be 1000 characters or fewer")
    .optional(),
  severity: GuardrailSeveritySchema.optional(),
  repo_id: optionalRepoIdSchema,
  repoId: optionalRepoIdSchema,
  is_active: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export type UpdateGuardrailInput = z.infer<typeof updateGuardrailSchema>;

/**
 * Scoped repository metadata joined onto guardrail query responses.
 */
export interface GuardrailRepoSummary {
  id: string;
  fullName: string;
  isActive: boolean;
}

/**
 * Guardrail entity with optional associated repository information.
 */
export interface GuardrailWithRepo {
  id: string;
  orgId: string;
  repoId: string | null;
  name: string;
  description: string;
  severity: GuardrailSeverity;
  isActive: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
  repo?: GuardrailRepoSummary | null;
}

export const GUARDRAIL_LOG_SEVERITIES = ["info", "warning", "critical"] as const;
export const GuardrailLogSeveritySchema = z.enum(GUARDRAIL_LOG_SEVERITIES);
export type GuardrailLogSeverity = (typeof GUARDRAIL_LOG_SEVERITIES)[number];

export const guardrailLogsQuerySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 20))
    .pipe(z.number().min(1).max(100)),
  offset: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 0))
    .pipe(z.number().min(0)),
  page: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : undefined))
    .pipe(z.number().min(1).optional()),
  guardrail_id: z.string().uuid().optional(),
  guardrailId: z.string().uuid().optional(),
  repo_id: z.string().uuid().optional(),
  repoId: z.string().uuid().optional(),
  severity: GuardrailLogSeveritySchema.optional(),
});

export type GuardrailLogsQuery = z.infer<typeof guardrailLogsQuerySchema>;

export interface GuardrailLogItem {
  id: string;
  orgId: string;
  repoId: string;
  guardrailId: string;
  pullRequestNumber: number;
  filePath: string;
  severity: GuardrailLogSeverity;
  message: string;
  createdAt: Date | string;
  repo?: {
    id: string;
    fullName: string;
  } | null;
  guardrail?: {
    id: string;
    name: string;
    severity: string;
  } | null;
  remediationTask?: {
    id: string;
    status: string;
    prUrl?: string | null;
    prNumber?: number | null;
  } | null;
}
