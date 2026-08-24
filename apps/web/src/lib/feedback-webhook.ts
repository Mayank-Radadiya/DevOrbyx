/**
 * Feedback Webhook Notification Dispatcher
 *
 * Sends real-time team alerts to Slack or Discord incoming webhooks
 * when users submit in-app feedback or bug reports.
 *
 * Security & Reliability:
 * - Markdown & Mention Sanitization: Prevents markdown link spoofing and @everyone ping abuse.
 * - Non-blocking / Fail-Safe: Webhook network failures or timeouts never impede DB persistence.
 */

export interface FeedbackWebhookPayload {
  feedbackId?: string;
  userId: string;
  userEmail: string;
  userName?: string;
  orgSlug?: string;
  type: "bug" | "feature_request" | "general" | string;
  message: string;
  pageUrl?: string | null;
  createdAt?: Date | string;
}

const TYPE_LABELS: Record<string, string> = {
  bug: "Bug Report 🐛",
  feature_request: "Feature Request ✨",
  general: "General Feedback 💬",
};

const DISCORD_COLORS: Record<string, number> = {
  bug: 0xef4444, // Red
  feature_request: 0x3b82f6, // Blue
  general: 0x10b981, // Emerald
};

/**
 * Sanitizes untrusted user input before inclusion in Slack / Discord markdown payloads.
 * Neutralizes markdown link syntax, script tags, angle brackets, and mass mentions.
 */
export function sanitizeWebhookText(text: string): string {
  if (!text) return "";

  return (
    text
      // Neutralize Discord/Slack mention pings
      .replace(/@(everyone|here)/gi, "@\u200B$1")
      // Escape angle brackets (<url|label> or <@userId>)
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      // Break markdown link injections [text](url)
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "[$1] ($2)")
      .trim()
  );
}

/**
 * Builds the Slack incoming webhook payload.
 */
export function buildSlackPayload(data: FeedbackWebhookPayload) {
  const typeLabel = TYPE_LABELS[data.type] || data.type;
  const sanitizedMsg = sanitizeWebhookText(data.message);
  const sanitizedUrl = data.pageUrl ? sanitizeWebhookText(data.pageUrl) : "N/A";
  const sanitizedUser = sanitizeWebhookText(data.userEmail);
  const sanitizedOrg = data.orgSlug ? sanitizeWebhookText(data.orgSlug) : "Global / None";

  return {
    text: `[Feedback] ${typeLabel} from ${sanitizedUser}: ${sanitizedMsg.slice(0, 120)}`,
    blocks: [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: `New In-App Feedback: ${typeLabel}`,
          emoji: true,
        },
      },
      {
        type: "section",
        fields: [
          {
            type: "mrkdwn",
            text: `*Type:*\n${typeLabel}`,
          },
          {
            type: "mrkdwn",
            text: `*User:*\n${sanitizedUser}`,
          },
          {
            type: "mrkdwn",
            text: `*Page URL:*\n\`${sanitizedUrl}\``,
          },
          {
            type: "mrkdwn",
            text: `*Organization:*\n${sanitizedOrg}`,
          },
        ],
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*Message:*\n${sanitizedMsg}`,
        },
      },
    ],
  };
}

/**
 * Builds the Discord incoming webhook payload.
 */
export function buildDiscordPayload(data: FeedbackWebhookPayload) {
  const typeLabel = TYPE_LABELS[data.type] || data.type;
  const color = DISCORD_COLORS[data.type] || 0x6366f1;
  const sanitizedMsg = sanitizeWebhookText(data.message);
  const sanitizedUrl = data.pageUrl ? sanitizeWebhookText(data.pageUrl) : "N/A";
  const sanitizedUser = sanitizeWebhookText(data.userEmail);

  return {
    content: "📢 **New In-App User Feedback Received**",
    embeds: [
      {
        title: typeLabel,
        description: sanitizedMsg,
        color,
        fields: [
          { name: "User", value: sanitizedUser, inline: true },
          { name: "Type", value: data.type, inline: true },
          { name: "Page URL", value: sanitizedUrl, inline: false },
          ...(data.orgSlug
            ? [{ name: "Organization", value: sanitizeWebhookText(data.orgSlug), inline: true }]
            : []),
        ],
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

/**
 * Fires non-blocking HTTP POST requests to configured Slack or Discord webhooks.
 * Catches all internal errors to guarantee main request resilience.
 */
export async function sendFeedbackWebhookNotification(data: FeedbackWebhookPayload): Promise<void> {
  const slackUrl = process.env.SLACK_WEBHOOK_URL?.trim();
  const discordUrl = process.env.DISCORD_WEBHOOK_URL?.trim();

  if (!slackUrl && !discordUrl) {
    return;
  }

  const dispatches: Promise<void>[] = [];

  if (slackUrl) {
    dispatches.push(
      (async () => {
        try {
          const payload = buildSlackPayload(data);
          const res = await fetch(slackUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(5000),
          });
          if (!res.ok) {
            console.warn(`[Feedback Webhook] Slack webhook responded with HTTP ${res.status}`);
          }
        } catch (err) {
          console.warn("[Feedback Webhook] Failed to deliver Slack alert:", err);
        }
      })()
    );
  }

  if (discordUrl) {
    dispatches.push(
      (async () => {
        try {
          const payload = buildDiscordPayload(data);
          const res = await fetch(discordUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(5000),
          });
          if (!res.ok) {
            console.warn(`[Feedback Webhook] Discord webhook responded with HTTP ${res.status}`);
          }
        } catch (err) {
          console.warn("[Feedback Webhook] Failed to deliver Discord alert:", err);
        }
      })()
    );
  }

  await Promise.allSettled(dispatches);
}
