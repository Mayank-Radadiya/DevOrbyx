import { z } from "zod";

export const FEEDBACK_CATEGORIES = ["bug", "feature_request", "question"] as const;
export const FeedbackCategorySchema = z.enum(FEEDBACK_CATEGORIES);
export type FeedbackCategory = z.infer<typeof FeedbackCategorySchema>;

export const FEEDBACK_CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  bug: "Bug",
  feature_request: "Feature Request",
  question: "Question",
};

/**
 * Strict schema for the developer "Report Issue" dialog payload.
 * Debug info is intentionally NOT part of this payload: when requested,
 * the server fetches and redacts it itself so PII never crosses the wire.
 */
export const reportIssueSchema = z.object({
  category: FeedbackCategorySchema,
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters")
    .max(120, "Title must be 120 characters or fewer"),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters")
    .max(5000, "Description must be 5000 characters or fewer"),
  includeDebugInfo: z.boolean().default(false),
  currentPath: z.string().max(2048).optional(),
});

export type ReportIssueInput = z.infer<typeof reportIssueSchema>;
