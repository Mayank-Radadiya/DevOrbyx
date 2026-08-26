import { and, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, notifications, orgMemberships, type Notification, type NotificationType } from "@/db";

export const NOTIFICATION_TYPES = [
  "success",
  "info",
  "warning",
  "error",
  "approval_requested",
  "budget_exceeded",
  "run_completed",
  "run_failed",
  "takeover",
  "clarifying_question",
  "guardrail_alert",
  "remediation_complete",
  "pr_reviewed",
  "system",
] as const;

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

/**
 * Zod validation schema for creating a notification (Task 77 / Task 125 spec shape).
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
  message: z.string().trim().min(1, "Notification message is required").max(4096),
  actionUrl: z.string().trim().max(2048).nullable().optional(),
  relatedRunId: z
    .string()
    .uuid("Invalid relatedRunId format: must be a valid UUID")
    .nullable()
    .optional(),
});

export type CreateNotificationParams = z.infer<typeof createNotificationSchema>;

/** In-memory debounce cache to prevent spamming within tight loops (e.g. 5 minutes) */
const debounceCache = new Map<string, number>();
const DEBOUNCE_WINDOW_MS = 5 * 60 * 1000;

function isDebounced(key: string, windowMs = DEBOUNCE_WINDOW_MS): boolean {
  const now = Date.now();
  const lastTime = debounceCache.get(key);
  if (lastTime && now - lastTime < windowMs) {
    return true;
  }
  debounceCache.set(key, now);
  // Periodically sweep old entries
  if (debounceCache.size > 2000) {
    for (const [k, ts] of debounceCache.entries()) {
      if (now - ts > windowMs) {
        debounceCache.delete(k);
      }
    }
  }
  return false;
}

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
      message: validated.message,
      actionUrl: validated.actionUrl || null,
      relatedRunId: validated.relatedRunId || null,
    })
    .returning();

  // ponytail: SSE live-push not wired — services/sse-relay only subscribes to
  // `run:*:events` pub/sub channels today. When real-time delivery lands,
  // publish newNotification to a `user:{validated.userId}:events` channel here;
  // clients currently fall back to 30s polling (use-notifications hook).
  return newNotification;
}

export interface NotifyGuardrailViolationInput {
  orgId: string;
  repoId: string;
  repoName?: string;
  pullRequestNumber?: number | null;
  count?: number;
  violationMessage?: string;
  filePath?: string;
  actionUrl?: string;
}

/**
 * Triggers a debounced in-app notification to all owners and maintainers of an organization
 * when a critical guardrail violation occurs (Task 125).
 *
 * Debouncing ensures that if 50 critical violations happen in a single PR push,
 * only a single summary notification (e.g. "50 critical guardrails violated in repo-name")
 * is delivered to each owner/maintainer, preventing inbox flooding.
 */
export async function notifyGuardrailViolation(
  input: NotifyGuardrailViolationInput
): Promise<{ count: number; notifiedUsers: string[]; debounced?: boolean }> {
  const {
    orgId,
    repoId,
    repoName = "repository",
    pullRequestNumber,
    count = 1,
    violationMessage,
    filePath,
    actionUrl,
  } = input;

  const prText = pullRequestNumber ? ` on PR #${pullRequestNumber}` : "";
  const debounceKey = `guardrail-violation:${orgId}:${repoId}:${pullRequestNumber || "general"}`;

  if (isDebounced(debounceKey)) {
    return { count: 0, notifiedUsers: [], debounced: true };
  }

  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!orgId || typeof orgId !== "string" || !UUID_REGEX.test(orgId)) {
    return { count: 0, notifiedUsers: [] };
  }

  const title =
    count > 1
      ? `Critical Guardrail Violations in ${repoName}`
      : `Critical Guardrail Violation in ${repoName}`;

  const message =
    count > 1
      ? `${count} critical guardrails violated in ${repoName}${prText}`
      : `Critical violation detected in ${filePath || "code"}${prText}: ${violationMessage || "Security guardrail violation"}`;

  try {
    // 1. Query all users with owner or maintainer roles in the organization
    const members = await db
      .select({ userId: orgMemberships.userId })
      .from(orgMemberships)
      .where(
        and(eq(orgMemberships.orgId, orgId), inArray(orgMemberships.role, ["owner", "maintainer"]))
      );

    if (!members || members.length === 0) {
      return { count: 0, notifiedUsers: [] };
    }

    const recipientUserIds = Array.from(new Set(members.map((m) => m.userId)));
    const fiveMinutesAgo = new Date(Date.now() - DEBOUNCE_WINDOW_MS);
    const notifiedUsers: string[] = [];

    // 2. Insert notifications for each recipient, checking DB-level duplicate throttle
    for (const userId of recipientUserIds) {
      const [duplicate] = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, userId),
            eq(notifications.type, "guardrail_alert"),
            eq(notifications.title, title),
            gte(notifications.createdAt, fiveMinutesAgo)
          )
        )
        .limit(1);

      if (!duplicate) {
        await db.insert(notifications).values({
          userId,
          orgId,
          type: "guardrail_alert",
          title,
          message,
          actionUrl: actionUrl || null,
        });
        notifiedUsers.push(userId);
      }
    }

    return { count: notifiedUsers.length, notifiedUsers };
  } catch (error) {
    console.error("[Notifications] Failed to notify guardrail violation:", error);
    return { count: 0, notifiedUsers: [] };
  }
}

export interface NotifyRemediationCompleteInput {
  userId: string;
  orgId?: string;
  repoName?: string;
  pullRequestNumber?: number | null;
  prUrl?: string | null;
  filePath?: string | null;
}

/**
 * Inserts an in-app notification for the user who initiated a PR/remediation
 * when an automated fix is committed (Task 114 / Task 125).
 */
export async function notifyRemediationComplete(
  input: NotifyRemediationCompleteInput
): Promise<Notification | null> {
  const { userId, orgId, pullRequestNumber, prUrl, filePath } = input;

  if (!userId) return null;

  const prText = pullRequestNumber ? ` #${pullRequestNumber}` : "";
  const fileText = filePath ? ` for ${filePath}` : "";

  try {
    const [newNotification] = await db
      .insert(notifications)
      .values({
        userId,
        orgId: orgId ?? null,
        type: "remediation_complete",
        title: "Auto-Remediation Fix Committed",
        message: `Auto-fix PR${prText} was opened${fileText}.`,
        actionUrl: prUrl || null,
      })
      .returning();

    return newNotification;
  } catch (error) {
    console.error("[Notifications] Failed to notify remediation completion:", error);
    return null;
  }
}
