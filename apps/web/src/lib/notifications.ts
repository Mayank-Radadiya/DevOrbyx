import { and, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  notifications,
  orgMemberships,
  agentEventLogs,
  type Notification,
  type NotificationType,
} from "@/db";
import { isValidUuid } from "./rbac";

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
 * Canonical form is a single params object. Also accepts the Task 41 spec
 * positional form `createNotification(userId, type, title, body, link, relatedRunId)`.
 */
export async function createNotification(
  params: CreateNotificationParams | string,
  type?: CreateNotificationParams["type"],
  title?: string,
  body?: string,
  link?: string | null,
  relatedRunId?: string | null
): Promise<Notification> {
  const normalized: CreateNotificationParams =
    typeof params === "string"
      ? {
          userId: params,
          type: type as CreateNotificationParams["type"],
          title: title ?? "",
          message: body ?? "",
          actionUrl: link ?? null,
          relatedRunId: relatedRunId ?? null,
        }
      : params;
  const validated = createNotificationSchema.parse(normalized);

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

  if (!isValidUuid(orgId)) {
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

export interface EventItem {
  eventType: string;
  summaryText?: string | null;
}

export function generateTakeoverSummary(events: EventItem[], diffFiles?: string[]): string {
  const modifiedFiles = new Set<string>(diffFiles || []);

  for (const event of events) {
    const summaryText = event.summaryText || "";
    const eventType = event.eventType || "";

    if (eventType === "agent_step") {
      const jsonMatch = summaryText.match(/\{.*\}/);
      if (jsonMatch) {
        try {
          const args = JSON.parse(jsonMatch[0]);
          if (typeof args === "object" && args !== null) {
            const target =
              args.TargetFile || args.target_file || args.path || args.file_path || args.file;
            if (typeof target === "string") {
              const clean = target.replace("/workspace/", "").replace(/^\/+/, "");
              if (clean) modifiedFiles.add(clean);
            }
            const filesList = args.files || args.files_to_modify;
            if (Array.isArray(filesList)) {
              for (const f of filesList) {
                if (typeof f === "string" && f.trim()) {
                  modifiedFiles.add(f.replace("/workspace/", "").replace(/^\/+/, ""));
                }
              }
            }
          }
        } catch {
          // Ignore json parse error
        }
      }

      if (
        summaryText.includes("write_to_file") ||
        summaryText.includes("modify_file") ||
        summaryText.includes("edit_file") ||
        summaryText.includes("replace_file_content") ||
        summaryText.includes("create_file")
      ) {
        const fileMatches = summaryText.match(/['"]([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]+)['"]/g);
        if (fileMatches) {
          for (const fm of fileMatches) {
            const clean = fm.replace(/['"]/g, "").replace("/workspace/", "").replace(/^\/+/, "");
            if (clean && !clean.startsWith("http")) {
              modifiedFiles.add(clean);
            }
          }
        }
      }
    }
  }

  let filesCount = modifiedFiles.size;
  if (filesCount === 0) {
    for (const event of events) {
      const text = event.summaryText || "";
      const match = text.match(/(\d+)\s+files?\s+changed/i);
      if (match) {
        filesCount = Math.max(filesCount, parseInt(match[1], 10));
      }
    }
  }

  let passedGateB = false;
  let failedGateB = false;
  let failedTesting = false;
  let passedTesting = false;
  let testingInProgress = false;
  let budgetPaused = false;

  for (const event of events) {
    const evType = (event.eventType || "").toLowerCase();
    const summary = (event.summaryText || "").toLowerCase();

    if (
      evType === "gate_b_passed" ||
      summary.includes("gate_b_passed") ||
      summary.includes("passed gate b")
    ) {
      passedGateB = true;
    } else if (
      evType === "gate_b_rejected" ||
      summary.includes("gate_b_rejected") ||
      evType.includes("paused_rogue_agent_rollback") ||
      summary.includes("paused_rogue_agent_rollback")
    ) {
      failedGateB = true;
    }

    if (
      evType === "test_failed" ||
      summary.includes("test_failed") ||
      summary.includes("testsfailed") ||
      summary.includes("test failed")
    ) {
      failedTesting = true;
    } else if (evType === "tests_passed" || summary.includes("tests passed")) {
      passedTesting = true;
    } else if (evType === "testing" || summary === "testing") {
      testingInProgress = true;
    }

    if (
      evType === "budget_paused" ||
      evType.includes("paused_budget_exceeded") ||
      summary.includes("paused_budget_exceeded")
    ) {
      budgetPaused = true;
    }
  }

  if (filesCount === 0) {
    return "No code changes were made prior to handoff";
  }

  const fileStr = `Agent modified ${filesCount} file${filesCount !== 1 ? "s" : ""}`;

  if (passedGateB && failedTesting) {
    return `${fileStr} and successfully passed Gate B, but failed testing`;
  } else if (passedGateB && passedTesting) {
    return `${fileStr} and successfully passed Gate B and testing`;
  } else if (passedGateB) {
    return `${fileStr} and successfully passed Gate B`;
  } else if (failedGateB) {
    return `${fileStr}, but failed Gate B`;
  } else if (failedTesting) {
    return `${fileStr}, but failed testing`;
  } else if (testingInProgress) {
    return `${fileStr}, testing in progress`;
  } else if (budgetPaused) {
    return `${fileStr}, but paused due to budget cap`;
  } else {
    return `${fileStr} prior to handoff`;
  }
}

export interface NotifyTakeoverInput {
  runId: string;
  orgId: string;
  repoId?: string;
  repoFullName?: string;
  branchName: string;
  defaultBranch?: string;
  actorId?: string | null;
  summary?: string;
  diffFiles?: string[];
}

export async function notifyTakeover(
  input: NotifyTakeoverInput
): Promise<{ count: number; notifiedUsers: string[]; summary: string; actionUrl: string }> {
  const {
    runId,
    orgId,
    repoFullName = "",
    branchName,
    defaultBranch = "main",
    actorId: _actorId,
    diffFiles,
  } = input;

  if (!isValidUuid(orgId)) {
    return { count: 0, notifiedUsers: [], summary: "", actionUrl: "" };
  }

  const actionUrl = repoFullName
    ? `https://github.com/${repoFullName}/compare/${defaultBranch || "main"}...${branchName}`
    : "";

  let summary = input.summary;
  if (!summary) {
    try {
      const eventRows = await db
        .select({
          eventType: agentEventLogs.eventType,
          summaryText: agentEventLogs.summaryText,
        })
        .from(agentEventLogs)
        .where(eq(agentEventLogs.runId, runId));

      summary = generateTakeoverSummary(eventRows, diffFiles);
    } catch {
      summary = "No code changes were made prior to handoff";
    }
  }

  const title = "Human Takeover Initiated";
  const message = `Human takeover initiated for branch ${branchName}.\n\n${summary}`;

  try {
    const members = await db
      .select({ userId: orgMemberships.userId })
      .from(orgMemberships)
      .where(
        and(eq(orgMemberships.orgId, orgId), inArray(orgMemberships.role, ["owner", "maintainer"]))
      );

    if (!Array.isArray(members) || members.length === 0) {
      return { count: 0, notifiedUsers: [], summary, actionUrl };
    }

    const recipientUserIds = Array.from(new Set(members.map((m) => m.userId)));
    const fiveMinutesAgo = new Date(Date.now() - DEBOUNCE_WINDOW_MS);
    const notifiedUsers: string[] = [];

    for (const userId of recipientUserIds) {
      const [duplicate] = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, userId),
            eq(notifications.type, "takeover"),
            eq(notifications.title, title),
            gte(notifications.createdAt, fiveMinutesAgo)
          )
        )
        .limit(1);

      if (!duplicate) {
        await db.insert(notifications).values({
          userId,
          orgId,
          type: "takeover",
          title,
          message,
          actionUrl: actionUrl || null,
          relatedRunId: runId,
        });
        notifiedUsers.push(userId);
      }
    }

    return { count: notifiedUsers.length, notifiedUsers, summary, actionUrl };
  } catch (error) {
    console.error("[Notifications] Failed to notify takeover:", error);
    return { count: 0, notifiedUsers: [], summary, actionUrl };
  }
}
