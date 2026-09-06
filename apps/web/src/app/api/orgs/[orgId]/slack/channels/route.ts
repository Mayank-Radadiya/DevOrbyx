import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, slackInstallations } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { decrypt } from "@/lib/encryption";
import { listSlackChannels } from "@/lib/slack/client";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

const channelSchema = z.object({
  channel_id: z.string().min(1).max(64),
  channel_name: z.string().min(1).max(255).optional(),
});

/** GET /api/orgs/[orgId]/slack/channels — list bot-accessible channels (owner). */
export const GET = withRole("owner", async (_req: NextRequest, { orgId }) => {
  const [installation] = await db
    .select()
    .from(slackInstallations)
    .where(eq(slackInstallations.orgId, orgId))
    .limit(1);

  if (!installation) {
    return NextResponse.json(
      { error: "Slack is not connected for this organization" },
      { status: 404 }
    );
  }

  let botToken: string;
  try {
    botToken = decrypt(installation.botTokenEncrypted);
  } catch {
    return NextResponse.json({ error: "Failed to access Slack credentials" }, { status: 500 });
  }
  if (!botToken) {
    return NextResponse.json({ error: "Failed to access Slack credentials" }, { status: 500 });
  }

  try {
    const channels = await listSlackChannels(botToken);
    return NextResponse.json({
      success: true,
      data: {
        channels,
        defaultChannelId: installation.defaultChannelId,
        defaultChannelName: installation.defaultChannelName,
        teamId: installation.teamId,
        teamName: installation.teamName,
      },
    });
  } catch (error) {
    console.error("[slack channels GET]", error);
    return NextResponse.json({ error: "Failed to list Slack channels" }, { status: 502 });
  }
});

/** POST /api/orgs/[orgId]/slack/channels — set default notification channel (owner). */
export const POST = withRole("owner", async (req: NextRequest, { orgId, user }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = channelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const [installation] = await db
    .select({ id: slackInstallations.id })
    .from(slackInstallations)
    .where(eq(slackInstallations.orgId, orgId))
    .limit(1);

  if (!installation) {
    return NextResponse.json(
      { error: "Slack is not connected for this organization" },
      { status: 404 }
    );
  }

  try {
    await db
      .update(slackInstallations)
      .set({
        defaultChannelId: parsed.data.channel_id,
        defaultChannelName: parsed.data.channel_name ?? null,
        updatedAt: new Date(),
      })
      .where(eq(slackInstallations.id, installation.id));

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "slack.channel.update",
      targetType: "slack_installation",
      targetId: orgId,
      metadata: { channelId: parsed.data.channel_id },
    });
  } catch (error) {
    console.error("[slack channels POST]", error);
    return NextResponse.json({ error: "Failed to update default channel" }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    data: {
      channel_id: parsed.data.channel_id,
      channel_name: parsed.data.channel_name ?? null,
    },
  });
});
