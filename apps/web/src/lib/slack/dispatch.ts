import { eq } from "drizzle-orm";
import { db, slackInstallations } from "@/db";
import { decrypt } from "@/lib/encryption";
import type { SlackBlock } from "./blocks";

const CHAT_POST_MESSAGE_URL = "https://slack.com/api/chat.postMessage";

export type SlackDispatchResult =
  { status: "sent"; channel: string; ts?: string } | { status: "skipped"; reason: string };

function isRetryableSlackError(errorCode: string): boolean {
  return ["ratelimited", "internal_error", "service_unavailable"].includes(errorCode);
}

/**
 * Task 165: posts Block Kit payload to org's default Slack channel.
 * Graceful no-op when Slack not installed / no channel configured.
 * Token decrypted at dispatch moment; never leaves this function.
 */
export async function dispatchSlackMessage(
  orgId: string,
  blocks: SlackBlock[],
  fallbackText: string
): Promise<SlackDispatchResult> {
  const [installation] = await db
    .select()
    .from(slackInstallations)
    .where(eq(slackInstallations.orgId, orgId))
    .limit(1);

  if (!installation) return { status: "skipped", reason: "slack_not_installed" };
  if (!installation.defaultChannelId) {
    return { status: "skipped", reason: "no_default_channel" };
  }

  let botToken: string;
  try {
    botToken = decrypt(installation.botTokenEncrypted);
  } catch {
    return { status: "skipped", reason: "decrypt_failed" };
  }
  if (!botToken) return { status: "skipped", reason: "decrypt_failed" };

  let res: Response;
  try {
    res = await fetch(CHAT_POST_MESSAGE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${botToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        channel: installation.defaultChannelId,
        text: fallbackText.slice(0, 3000),
        blocks,
      }),
    });
  } catch (error) {
    throw new Error(`Slack chat.postMessage network failure: ${String(error)}`);
  }

  if (res.status === 429) {
    const retryAfter = res.headers.get("retry-after") || "30";
    const err = new Error(`Slack rate limited, retry after ${retryAfter}s`);
    (err as { retryable?: boolean }).retryable = true;
    throw err;
  }
  if (res.status >= 500) {
    const err = new Error(`Slack unavailable: HTTP ${res.status}`);
    (err as { retryable?: boolean }).retryable = true;
    throw err;
  }
  if (!res.ok) throw new Error(`Slack chat.postMessage failed: HTTP ${res.status}`);

  const data = (await res.json()) as { ok: boolean; error?: string; ts?: string };
  if (!data.ok) {
    const code = data.error || "unknown_error";
    if (isRetryableSlackError(code)) {
      const err = new Error(`Slack API retryable error: ${code}`);
      (err as { retryable?: boolean }).retryable = true;
      throw err;
    }
    if (code === "channel_not_found" || code === "not_in_channel") {
      return { status: "skipped", reason: code };
    }
    throw new Error(`Slack chat.postMessage failed: ${code}`);
  }
  return { status: "sent", channel: installation.defaultChannelId, ts: data.ts };
}
