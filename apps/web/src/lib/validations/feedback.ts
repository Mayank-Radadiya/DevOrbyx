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

/**
 * Task 124: In-App User Feedback & Bug Reporting System
 */
export const USER_FEEDBACK_TYPES = ["bug", "feature_request", "general"] as const;
export const UserFeedbackTypeSchema = z.enum(USER_FEEDBACK_TYPES);
export type UserFeedbackType = z.infer<typeof UserFeedbackTypeSchema>;

export const USER_FEEDBACK_TYPE_LABELS: Record<UserFeedbackType, string> = {
  bug: "Report a Bug",
  feature_request: "Request a Feature",
  general: "Other",
};

export const feedbackSubmissionSchema = z.object({
  type: UserFeedbackTypeSchema,
  message: z
    .string({ required_error: "Message is required" })
    .trim()
    .min(1, "Message is required")
    .max(1000, "Message must be 1000 characters or fewer"),
  page_url: z.string().max(2048).optional().nullable(),
  pageUrl: z.string().max(2048).optional().nullable(),
  org_id: z.string().uuid("Invalid organization ID").optional().nullable(),
  orgId: z.string().uuid("Invalid organization ID").optional().nullable(),
});

export type FeedbackSubmissionInput = z.infer<typeof feedbackSubmissionSchema>;
