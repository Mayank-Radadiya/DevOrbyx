import { z } from "zod";
import { db, notifications, type Notification, type NotificationType } from "@/db";

export const NOTIFICATION_TYPES = [
  "approval_requested",
  "budget_exceeded",
  "run_completed",
  "run_failed",
  "takeover",
  "clarifying_question",
] as const;

/**
 * Zod validation schema for creating a notification.
 */
export const createNotificationSchema = z.object({
  userId: z.string().uuid("Invalid userId format: must be a valid UUID"),
  orgId: z.string().uuid("Invalid orgId format: must be a valid UUID"),
  type: z.enum(NOTIFICATION_TYPES),
  title: z
    .string()
    .trim()
    .min(1, "Notification title is required")
    .max(255, "Notification title must not exceed 255 characters"),
  body: z.string().trim().min(1, "Notification body is required"),
  link: z.string().trim().nullable().optional(),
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
      orgId: validated.orgId,
      type: validated.type as NotificationType,
      title: validated.title,
      body: validated.body,
      link: validated.link || null,
      relatedRunId: validated.relatedRunId || null,
    })
    .returning();

  return newNotification;
}
