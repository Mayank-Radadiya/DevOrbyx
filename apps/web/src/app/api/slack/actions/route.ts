import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, repos, runs, slackInstallations } from "@/db";
import { verifySlackRequest } from "@/lib/slack/verify";
import {
  buildActionTakenBlocks,
  buildStaleStateBlocks,
  withoutActionBlocks,
  type SlackBlock,
} from "@/lib/slack/blocks";
import { postSlackResponse, updateSlackMessage } from "@/lib/slack/client";
import { decrypt } from "@/lib/encryption";
import { resolveSlackUserToMember } from "@/lib/slack/user-mapping";
import { signalRunWorkflow, type RunSignalName } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid, hasRequiredRole } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const TERMINAL_TAKEOVER_STATUSES = new Set(["completed", "cancelled", "human_takeover"]);

interface ActionMapping {
  signal: RunSignalName;
  label: string;
  audit: string;
  newStatus: "approved" | "rejected" | "human_takeover";
}

const ACTION_MAP: Record<string, ActionMapping> = {
  approve_gate_a: {
    signal: "approve",
    label: "approve",
    audit: "run.approved",
    newStatus: "approved",
  },
  approve_gate_b: {
    signal: "approve",
    label: "approve",
    audit: "run.approved",
    newStatus: "approved",
  },
  reject_run: { signal: "reject", label: "reject", audit: "run.rejected", newStatus: "rejected" },
  takeover_run: {
    signal: "human_takeover",
    label: "takeover",
    audit: "run.human_takeover",
    newStatus: "human_takeover",
  },
};

/**
 * POST /api/slack/actions — Slack interactivity webhook (Task 166).
 *
 * Unauthenticated by session; trust comes from HMAC verification with
 * SLACK_SIGNING_SECRET over the exact raw body, plus a team.id tenant
 * check against slack_installations. Routes button clicks to Temporal
 * run signals and overwrites the source message (buttons removed).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const signature = req.headers.get("x-slack-signature");
  const timestamp = req.headers.get("x-slack-request-timestamp");
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!signature || !timestamp || !secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return NextResponse.json({ error: "Failed to read request body" }, { status: 400 });
  }

  if (!verifySlackRequest(rawBody, timestamp, signature, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    const form = new URLSearchParams(rawBody);
    const inner = form.get("payload");
    if (!inner) throw new Error("missing payload");
    payload = JSON.parse(inner) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid Slack payload" }, { status: 400 });
  }

  const actions = payload.actions as Array<{ action_id?: string; value?: string }> | undefined;
  const actionId = actions?.[0]?.action_id;
  const mapping = actionId ? ACTION_MAP[actionId] : undefined;
  if (!actionId || !mapping) {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  let value: Record<string, unknown>;
  try {
    value = JSON.parse(actions![0]!.value || "") as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid action value" }, { status: 400 });
  }
  const runId =
    typeof value.runId === "string"
      ? value.runId
      : typeof value.run_id === "string"
        ? value.run_id
        : null;
  const valueOrgId =
    typeof value.orgId === "string"
      ? value.orgId
      : typeof value.org_id === "string"
        ? value.org_id
        : null;
  if (!runId || !valueOrgId || !isValidUuid(runId) || !isValidUuid(valueOrgId)) {
    return NextResponse.json({ error: "Invalid action value" }, { status: 400 });
  }

  const team = payload.team as { id?: string } | undefined;
  const slackUser = payload.user as { id?: string; username?: string; name?: string } | undefined;
  const username = slackUser?.username || slackUser?.name || "unknown";
  const responseUrl = typeof payload.response_url === "string" ? payload.response_url : null;
  const channel = payload.channel as { id?: string } | undefined;
  const message = payload.message as { ts?: string; blocks?: SlackBlock[] } | undefined;
  const container = payload.container as { message_ts?: string } | undefined;
  const messageTs = message?.ts || container?.message_ts || null;
  const originalBlocks: SlackBlock[] = Array.isArray(message?.blocks) ? message.blocks! : [];

  const [installation] = await db
    .select()
    .from(slackInstallations)
    .where(eq(slackInstallations.orgId, valueOrgId))
    .limit(1);
  if (!installation) {
    return NextResponse.json(
      { error: "Slack is not connected for this organization" },
      { status: 404 }
    );
  }
  if (!team?.id || team.id !== installation.teamId) {
    return NextResponse.json({ error: "Forbidden: workspace mismatch" }, { status: 403 });
  }

  const [row] = await db
    .select({
      id: runs.id,
      status: runs.status,
      temporalWorkflowId: runs.temporalWorkflowId,
      branchName: runs.branchName,
      orgId: repos.orgId,
    })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(eq(runs.id, runId))
    .limit(1);
  if (!row) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }
  if (row.orgId !== valueOrgId) {
    return NextResponse.json({ error: "Forbidden: organization mismatch" }, { status: 403 });
  }

  // Task 176: the clicker must map to a DevOrbit user with Maintainer+ role.
  // Previously any workspace member could approve runs — fail closed instead.
  const member = slackUser?.id
    ? await resolveSlackUserToMember({
        orgId: valueOrgId,
        botTokenEncrypted: installation.botTokenEncrypted,
        slackUserId: slackUser.id,
      })
    : null;
  if (!member || !hasRequiredRole(member.role, "maintainer")) {
    await overwriteMessage(responseUrl, installation.botTokenEncrypted, channel?.id, messageTs, [
      ...withoutActionBlocks(originalBlocks),
      {
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: `Not authorized: @${username} is not a Maintainer on this organization.`,
          },
        ],
      },
    ]);
    return NextResponse.json({ error: "Forbidden: Maintainer role required" }, { status: 403 });
  }

  // Stale-state gates — still overwrite the message so buttons disappear.
  if (mapping.newStatus !== "human_takeover" && row.status !== "awaiting_approval") {
    await overwriteMessage(
      responseUrl,
      installation.botTokenEncrypted,
      channel?.id,
      messageTs,
      buildStaleStateBlocks(originalBlocks, row.status)
    );
    return NextResponse.json({ ok: true, stale: true, status: row.status }, { status: 200 });
  }
  if (mapping.newStatus === "human_takeover") {
    if (TERMINAL_TAKEOVER_STATUSES.has(row.status)) {
      await overwriteMessage(
        responseUrl,
        installation.botTokenEncrypted,
        channel?.id,
        messageTs,
        buildStaleStateBlocks(originalBlocks, row.status)
      );
      return NextResponse.json({ ok: true, stale: true, status: row.status }, { status: 200 });
    }
    if (!row.branchName) {
      const blocks: SlackBlock[] = [
        ...withoutActionBlocks(originalBlocks),
        {
          type: "context",
          elements: [{ type: "mrkdwn", text: "Cannot take over run: no active branch exists." }],
        },
      ];
      await overwriteMessage(
        responseUrl,
        installation.botTokenEncrypted,
        channel?.id,
        messageTs,
        blocks
      );
      return NextResponse.json({ ok: true, stale: true, status: row.status }, { status: 200 });
    }
  }

  try {
    await signalRunWorkflow(row.temporalWorkflowId || row.id, mapping.signal, member.userId);
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (err?.name === "WorkflowNotFoundError" || err?.message?.includes("not found")) {
      await overwriteMessage(
        responseUrl,
        installation.botTokenEncrypted,
        channel?.id,
        messageTs,
        buildStaleStateBlocks(originalBlocks, row.status)
      );
      return NextResponse.json({ ok: true, stale: true, status: row.status }, { status: 200 });
    }
    throw error;
  }

  const update =
    mapping.newStatus === "rejected"
      ? {
          status: mapping.newStatus,
          rejectionReason: `Rejected via Slack by @${username}`,
          updatedAt: new Date(),
        }
      : { status: mapping.newStatus, updatedAt: new Date() };
  await db.update(runs).set(update).where(eq(runs.id, runId));

  try {
    await logAuditAction({
      orgId: valueOrgId,
      actorId: member.userId,
      action: mapping.audit,
      targetType: "run",
      targetId: runId,
      metadata: { via: "slack", slack_user: username, action_id: actionId },
    });
  } catch {
    // Non-fatal: signal already delivered.
  }

  await overwriteMessage(
    responseUrl,
    installation.botTokenEncrypted,
    channel?.id,
    messageTs,
    buildActionTakenBlocks(originalBlocks, mapping.label, username)
  );
  return NextResponse.json({ ok: true, status: mapping.newStatus }, { status: 200 });
}

async function overwriteMessage(
  responseUrl: string | null,
  botTokenEncrypted: string,
  channelId: string | undefined,
  messageTs: string | null,
  blocks: SlackBlock[]
): Promise<void> {
  if (responseUrl) {
    await postSlackResponse(responseUrl, blocks);
    return;
  }
  if (channelId && messageTs) {
    try {
      const botToken = decrypt(botTokenEncrypted);
      if (botToken) await updateSlackMessage(botToken, channelId, messageTs, blocks);
    } catch {
      // Best effort — signal already delivered.
    }
  }
}
