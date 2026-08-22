import { z } from "zod";

export const THEME_OPTIONS = ["light", "dark", "system"] as const;
export const ThemeSchema = z.enum(THEME_OPTIONS);
export type Theme = z.infer<typeof ThemeSchema>;

/**
 * Default fallback user preferences when not yet persisted or on API failure.
 */
export const DEFAULT_USER_PREFERENCES = {
  theme: "system" as Theme,
  enableInAppNotifications: true,
  enableEmailNotifications: true,
  notifyOnAiPrReviews: true,
  notifyOnAiIssueTriage: true,
} as const;

/**
 * Strict schema for user preferences payload.
 */
export const userPreferencesSchema = z.object({
  theme: ThemeSchema.default("system"),
  enableInAppNotifications: z.boolean().default(true),
  enableEmailNotifications: z.boolean().default(true),
  notifyOnAiPrReviews: z.boolean().default(true),
  notifyOnAiIssueTriage: z.boolean().default(true),
});

export type UserPreferences = z.infer<typeof userPreferencesSchema>;

/**
 * Partial update schema supporting both camelCase and snake_case API payload formats.
 */
export const updateUserPreferencesSchema = z
  .object({
    theme: ThemeSchema.optional(),
    enableInAppNotifications: z.boolean().optional(),
    enableEmailNotifications: z.boolean().optional(),
    notifyOnAiPrReviews: z.boolean().optional(),
    notifyOnAiIssueTriage: z.boolean().optional(),
    // snake_case aliases
    enable_in_app_notifications: z.boolean().optional(),
    enable_email_notifications: z.boolean().optional(),
    notify_on_ai_pr_reviews: z.boolean().optional(),
    notify_on_ai_issue_triage: z.boolean().optional(),
    // Optional display name update through preferences
    name: z.string().trim().min(1, "Name cannot be empty").max(100, "Name is too long").optional(),
    displayName: z
      .string()
      .trim()
      .min(1, "Name cannot be empty")
      .max(100, "Name is too long")
      .optional(),
  })
  .transform((data) => ({
    theme: data.theme,
    enableInAppNotifications: data.enableInAppNotifications ?? data.enable_in_app_notifications,
    enableEmailNotifications: data.enableEmailNotifications ?? data.enable_email_notifications,
    notifyOnAiPrReviews: data.notifyOnAiPrReviews ?? data.notify_on_ai_pr_reviews,
    notifyOnAiIssueTriage: data.notifyOnAiIssueTriage ?? data.notify_on_ai_issue_triage,
    name: data.name ?? data.displayName,
  }));

export type UpdateUserPreferencesInput = z.infer<typeof updateUserPreferencesSchema>;

/**
 * User Profile schema for personal information section.
 */
export const userProfileSchema = z.object({
  id: z.string().uuid().optional(),
  name: z
    .string()
    .trim()
    .min(1, "Display name is required")
    .max(100, "Display name must be 100 characters or fewer"),
  email: z.string().email("Invalid email address"),
  avatarUrl: z.string().url().nullable().optional(),
  githubUsername: z.string().optional(),
  emailVerified: z.boolean().optional(),
});

export type UserProfile = z.infer<typeof userProfileSchema>;

export const updateUserProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Display name is required")
    .max(100, "Display name must be 100 characters or fewer"),
});

export type UpdateUserProfileInput = z.infer<typeof updateUserProfileSchema>;
