import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, readDb, users, orgMemberships, repos, slackInstallations, intakeRecords } from "@/db";
import { verifySlackRequest } from "@/lib/slack/verify";
import { decrypt } from "@/lib/encryption";
import { hasRequiredRole, isValidUuid } from "@/lib/rbac";
import { extractIntakeContext } from "@/lib/intake/extractor";

export const dynamic = "force-dynamic";

/**
 * Fetches user email from Slack Web API using the installation's bot token.
 */
async function fetchSlackUserEmail(botToken: string, slackUserId: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://slack.com/api/users.info?user=${encodeURIComponent(slackUserId)}`,
      {
        headers: { Authorization: `Bearer ${botToken}` },
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      user?: { profile?: { email?: string } };
    };
    if (data.ok && data.user?.profile?.email) {
      return data.user.profile.email.trim().toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Strips leading/trailing bot mention tags like `<@U123456789>` from message text.
 */
function cleanSlackMessageText(text: string, botUserId?: string): string {
  let cleaned = text;
  if (botUserId) {
    cleaned = cleaned.replace(new RegExp(`<@${botUserId}>`, "g"), "");
  }
  // Also strip generic leading mention tags <@U[A-Z0-9]+>
  cleaned = cleaned.replace(/^<@[A-Z0-9]+>\s*/, "");
  return cleaned.trim();
}

/**
 * POST /api/webhooks/slack/events
 *
 * Slack Events API webhook endpoint.
 *
 * Inbound processing:
 * 1. Verifies raw request HMAC signature using `X-Slack-Signature`.
 * 2. Responds to `url_verification` challenge.
 * 3. Filters to messages directed at the bot (DMs, app mentions, or in designated intake channel).
 * 4. Resolves workspace `team_id` to DevOrbit `org_id` via `slack_installations`.
 * 5. Resolves Slack user to an active DevOrbit user and verifies contributor permissions.
 * 6. Executes structured context extraction via LiteLLM.
 * 7. Persists pending record to `intake_records` table (stops short of GitHub creation).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const signature = req.headers.get("x-slack-signature");
  const timestamp = req.headers.get("x-slack-request-timestamp");
  const secret = process.env.SLACK_SIGNING_SECRET;

  const rawBody = await req.text();

  // Signature verification first — fail closed on bad or missing signature
  if (!signature || !timestamp || !secret) {
    return NextResponse.json(
      { error: "Unauthorized: Missing signature headers or secret" },
      { status: 401 }
    );
  }

  if (!verifySlackRequest(rawBody, timestamp, signature, secret)) {
    return NextResponse.json({ error: "Unauthorized: Invalid Slack signature" }, { status: 401 });
  }

  let body: Record<string, any>;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
  }

  // 1. Handle URL Verification Challenge Handshake
  if (body.type === "url_verification") {
    return NextResponse.json({ challenge: body.challenge });
  }

  // We only process event_callback events
  if (body.type !== "event_callback" || !body.event) {
    return NextResponse.json(
      { ok: true, ignored: true, reason: "unsupported_event_type" },
      { status: 200 }
    );
  }

  const event = body.event;

  // Ignore bot messages and message sub-events from bots
  if (event.bot_id || event.subtype === "bot_message") {
    return NextResponse.json({ ok: true, ignored: true, reason: "bot_message" }, { status: 200 });
  }

  const teamId = body.team_id;
  if (!teamId) {
    return NextResponse.json({ error: "Missing team_id in payload" }, { status: 400 });
  }

  // 2. Tenant Resolution: Map Slack team_id to DevOrbit organization
  const [installation] = await readDb
    .select({
      orgId: slackInstallations.orgId,
      botUserId: slackInstallations.botUserId,
      botTokenEncrypted: slackInstallations.botTokenEncrypted,
      defaultChannelId: slackInstallations.defaultChannelId,
    })
    .from(slackInstallations)
    .where(eq(slackInstallations.teamId, teamId))
    .limit(1);

  if (!installation) {
    return NextResponse.json(
      { ok: true, ignored: true, reason: "unconnected_workspace" },
      { status: 200 }
    );
  }

  // 3. Filter: Only capture messages shared directly with bot or in designated intake channel
  const isDirectMessage = event.channel_type === "im" || event.channel_type === "mpim";
  const isAppMention = event.type === "app_mention";
  const isDesignatedChannel =
    Boolean(installation.defaultChannelId) && event.channel === installation.defaultChannelId;
  const mentionsBot =
    Boolean(installation.botUserId) &&
    typeof event.text === "string" &&
    event.text.includes(`<@${installation.botUserId}>`);

  const isIntakeTarget = isDirectMessage || isAppMention || isDesignatedChannel || mentionsBot;

  if (!isIntakeTarget) {
    return NextResponse.json(
      { ok: true, ignored: true, reason: "not_intake_target" },
      { status: 200 }
    );
  }

  // 4. Sender Resolution: Map Slack user to DevOrbit user
  const slackUserId = event.user;
  if (!slackUserId) {
    return NextResponse.json({ ok: true, ignored: true, reason: "missing_user" }, { status: 200 });
  }

  let userEmail: string | null =
    event.user_email || event.user_profile?.email || body.user_email || null;

  if (!userEmail && installation.botTokenEncrypted) {
    try {
      const decryptedToken = decrypt(installation.botTokenEncrypted);
      if (decryptedToken) {
        userEmail = await fetchSlackUserEmail(decryptedToken, slackUserId);
      }
    } catch {
      // Decryption or Slack API lookup failed
    }
  }

  // Look up user by email or by UUID if passed directly
  let targetUser: { id: string; email: string | null } | undefined;

  if (userEmail) {
    const [found] = await readDb
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(and(eq(sql`lower(${users.email})`, userEmail.toLowerCase()), isNull(users.deletedAt)))
      .limit(1);
    targetUser = found;
  } else if (isValidUuid(slackUserId)) {
    const [found] = await readDb
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(and(eq(users.id, slackUserId), isNull(users.deletedAt)))
      .limit(1);
    targetUser = found;
  }

  if (!targetUser) {
    return NextResponse.json(
      { ok: true, ignored: true, reason: "unmapped_sender" },
      { status: 200 }
    );
  }

  // 5. Verify Contributor Permissions in the organization
  const [membership] = await readDb
    .select({
      role: orgMemberships.role,
    })
    .from(orgMemberships)
    .where(
      and(eq(orgMemberships.orgId, installation.orgId), eq(orgMemberships.userId, targetUser.id))
    )
    .limit(1);

  if (!membership || !hasRequiredRole(membership.role, "contributor")) {
    return NextResponse.json(
      { ok: true, ignored: true, reason: "insufficient_permissions" },
      { status: 200 }
    );
  }

  // 6. Query active repositories strictly scoped to this organization (Tenant Isolation)
  const availableRepos = await readDb
    .select({
      id: repos.id,
      fullName: repos.fullName,
    })
    .from(repos)
    .where(and(eq(repos.orgId, installation.orgId), eq(repos.isActive, true)));

  // Clean raw text (remove bot mention tags)
  const rawText = cleanSlackMessageText(event.text || "", installation.botUserId);

  // 7. Extract structured issue metadata via LiteLLM
  const { context, suggestedRepoId } = await extractIntakeContext({
    rawText: rawText || "(Empty Slack message)",
    orgId: installation.orgId,
    userId: targetUser.id,
    availableRepos,
  });

  const sourceMessageId = event.ts || event.event_ts || body.event_id || null;

  // 8. Persist intake record with status = 'pending'
  const [record] = await db
    .insert(intakeRecords)
    .values({
      orgId: installation.orgId,
      userId: targetUser.id,
      source: "slack",
      sourceMessageId: sourceMessageId ? String(sourceMessageId) : null,
      rawPayload: body,
      extractedTitle: context.title,
      extractedDescription: context.description,
      suggestedRepoId,
      referencedFiles: context.referenced_files,
      referencedErrors: context.referenced_errors,
      status: "pending",
    })
    .returning();

  return NextResponse.json(
    {
      ok: true,
      recordId: record.id,
      status: record.status,
      extractedTitle: record.extractedTitle,
      suggestedRepoId: record.suggestedRepoId,
    },
    { status: 201 }
  );
}
