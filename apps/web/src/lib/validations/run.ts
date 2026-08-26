import { z } from "zod";

/**
 * Epic 7 run lifecycle validation schemas (Tasks 67-71).
 */

export const createRunSchema = z.object({
  issueId: z.string().uuid("Invalid issue id").optional(),
  title: z.string().trim().min(1, "Title is required").max(500),
  body: z.string().max(50_000).optional().default(""),
});

export type CreateRunInput = z.infer<typeof createRunSchema>;

export const planEditSchema = z.object({
  instruction: z.string().trim().min(1, "Steering instruction is required").max(2_000),
});

export type PlanEditInput = z.infer<typeof planEditSchema>;

export const rejectRunSchema = z.object({
  reason: z.string().trim().max(1_000).optional(),
});

export const approveRunSchema = z.object({
  approved: z.literal(true, { message: "approved must be true to approve a run" }),
  // Task 70 contract: {approved, userId, reason?} — shared with the Slack
  // webhook (T176) and email landing (T178) callers. The authenticated
  // session remains the authority for attribution; this field is validated
  // for shape so external callers can adopt the same payload unchanged.
  userId: z.string().uuid("userId must be a valid UUID"),
  reason: z.string().trim().max(1_000).optional(),
});

export type ApproveRunInput = z.infer<typeof approveRunSchema>;

export type RejectRunInput = z.infer<typeof rejectRunSchema>;
