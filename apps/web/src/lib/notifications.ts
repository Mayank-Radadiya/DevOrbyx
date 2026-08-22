import { z } from "zod";
import { db, notifications, type Notification, type NotificationType } from "@/db";

export const NOTIFICATION_TYPES = ["success", "info", "warning", "error"] as const;

/**
 * Safe default preferences applied when a user has no user_preferences row
 * (Task 83): all delivery channels on, 'system' theme.
 */
export const DEFAULT_USER_PREFERENCES = {
  emailNotifications: true,
  inAppNotifications: true,
  notifyOnPrReview: true,
  notifyOnIssueTriage: true,
  theme: "system",
} as const;

/** Notification categories that map to per-user opt-out toggles in user_preferences. */
export const NOTIFICATION_CATEGORIES = ["pr_review", "issue_triage"] as const;

/**
 * Zod validation schema for creating a notification (Task 77 spec shape).
 */
export const createNotificationSchema = z.object({
  userId: z.string().uuid("Invalid userId format: must be a valid UUID"),
  orgId: z.string().uuid("Invalid orgId format: must be a valid UUID").nullable().optional(),
  type: z.enum(NOTIFICATION_TYPES),
  title: z
    .string()
    .trim()
    .min(1, "Notification title is required")
    .max(255, "Notification title must not exceed 255 characters"),
  message: z.string().trim().nullable().optional(),
  actionUrl: z.string().trim().max(2048).nullable().optional(),
  relatedRunId: z
    .string()
    .uuid("Invalid relatedRunId format: must be a valid UUID")
    .nullable()
    .optional(),
});

export type CreateNotificationParams = z.infer<typeof createNotificationSchema>;

/**
 * Creates and persists a new in-app notification for a user.
 * Called internally by workflow engines, background tasks, and API triggers.
 *
 * @param params Notification payload including recipient user, org, classification, and content.
 * @returns The newly created Notification database record.
 */
export async function createNotification(params: CreateNotificationParams): Promise<Notification> {
  const validated = createNotificationSchema.parse(params);

  const [newNotification] = await db
    .insert(notifications)
    .values({
      userId: validated.userId,
      orgId: validated.orgId ?? null,
      type: validated.type as NotificationType,
      title: validated.title,
      message: validated.message || null,
      actionUrl: validated.actionUrl || null,
      relatedRunId: validated.relatedRunId || null,
    })
    .returning();

  return newNotification;
}
