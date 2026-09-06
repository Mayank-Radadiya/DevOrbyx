/** Minimal Slack Web API client over fetch (no @slack/web-api dep — see note below). */

export const SLACK_BOT_SCOPES = ["chat:write", "channels:read", "groups:read", "incoming-webhook"];

const AUTHORIZE_URL = "https://slack.com/oauth/v2/authorize";
const OAUTH_ACCESS_URL = "https://slack.com/api/oauth.v2.access";
const CONVERSATIONS_LIST_URL = "https://slack.com/api/conversations.list";
const CHAT_UPDATE_URL = "https://slack.com/api/chat.update";

function clientId(): string {
  return process.env.SLACK_CLIENT_ID || "";
}

function redirectUri(): string | undefined {
  return process.env.SLACK_REDIRECT_URI || undefined;
}

export function buildSlackAuthorizeUrl(state: string): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_id", clientId());
  url.searchParams.set("scope", SLACK_BOT_SCOPES.join(","));
  url.searchParams.set("state", state);
  const redirect = redirectUri();
  if (redirect) url.searchParams.set("redirect_uri", redirect);
  return url.toString();
}

export interface SlackOAuthAccess {
  accessToken: string;
  teamId: string;
  teamName: string;
  botUserId: string;
}

/** Exchanges an OAuth code for a bot token. Throws on any Slack-level failure. */
export async function exchangeCodeForToken(code: string): Promise<SlackOAuthAccess> {
  const body = new URLSearchParams({
    client_id: process.env.SLACK_CLIENT_ID || "",
    client_secret: process.env.SLACK_CLIENT_SECRET || "",
    code,
  });
  const redirect = redirectUri();
  if (redirect) body.set("redirect_uri", redirect);
  const res = await fetch(OAUTH_ACCESS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) throw new Error(`Slack oauth.v2.access failed: ${res.status}`);
  const data = (await res.json()) as {
    ok: boolean;
    error?: string;
    access_token?: string;
    team?: { id?: string; name?: string };
    bot_user_id?: string;
  };
  if (!data.ok || !data.access_token || !data.team?.id) {
    throw new Error(`Slack oauth.v2.access failed: ${data.error || "unknown_error"}`);
  }
  return {
    accessToken: data.access_token,
    teamId: data.team.id,
    teamName: data.team.name || "",
    botUserId: data.bot_user_id || "",
  };
}

export interface SlackChannel {
  id: string;
  name: string;
  isPrivate: boolean;
}

/** Lists public + bot-accessible private channels, following cursor pagination. */
export async function listSlackChannels(botToken: string): Promise<SlackChannel[]> {
  const channels: SlackChannel[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const url = new URL(CONVERSATIONS_LIST_URL);
    url.searchParams.set("types", "public_channel,private_channel");
    url.searchParams.set("exclude_archived", "true");
    url.searchParams.set("limit", "200");
    if (cursor) url.searchParams.set("cursor", cursor);
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${botToken}` },
    });
    if (!res.ok) throw new Error(`Slack conversations.list failed: ${res.status}`);
    const data = (await res.json()) as {
      ok: boolean;
      error?: string;
      channels?: Array<{ id?: string; name?: string; is_private?: boolean }>;
      response_metadata?: { next_cursor?: string };
    };
    if (!data.ok)
      throw new Error(`Slack conversations.list failed: ${data.error || "unknown_error"}`);
    for (const c of data.channels || []) {
      if (c.id && c.name) channels.push({ id: c.id, name: c.name, isPrivate: !!c.is_private });
    }
    cursor = data.response_metadata?.next_cursor || undefined;
    if (!cursor) break;
  }
  return channels;
}

// ponytail: raw fetch instead of @slack/web-api — add dep when Block Kit/interactivity (T165+) needs it.

/** Task 166: overwrite the source message via the payload's response_url (no auth). */
export async function postSlackResponse(
  responseUrl: string,
  blocks: Record<string, unknown>[]
): Promise<void> {
  const res = await fetch(responseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ replace_original: true, blocks }),
  });
  if (!res.ok) throw new Error(`Slack response_url update failed: ${res.status}`);
}

/** Task 166: fallback overwrite via chat.update when response_url is absent. */
export async function updateSlackMessage(
  botToken: string,
  channel: string,
  ts: string,
  blocks: Record<string, unknown>[]
): Promise<void> {
  const res = await fetch(CHAT_UPDATE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${botToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ channel, ts, blocks }),
  });
  if (!res.ok) throw new Error(`Slack chat.update failed: ${res.status}`);
  const data = (await res.json()) as { ok: boolean; error?: string };
  if (!data.ok) throw new Error(`Slack chat.update failed: ${data.error || "unknown_error"}`);
}
