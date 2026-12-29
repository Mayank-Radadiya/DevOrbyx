import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, slackInstallations } from "@/db";
import { verifySlackRequest } from "@/lib/slack/verify";
import { routeSlackCommand } from "@/lib/slack/command-handlers";

export const dynamic = "force-dynamic";

/**
 * POST /api/slack/commands
 *
 * Slack slash-command webhook (e.g. `/devorbit status <run_id>`).
 *
 * Security:
 * 1. Unauthenticated endpoint — trust comes from the `X-Slack-Signature` /
 *    `X-Slack-Request-Timestamp` HMAC, verified on the RAW body before any
 *    parsing or DB access. Invalid signatures → 401.
 * 2. Cross-tenant: the Slack `team_id` is mapped to a DevOrbit `org_id` via the
 *    `slack_installations` table, and every run query in the handlers is scoped
 *    by that org — Workspace A users can never address Workspace B's runs.
 *
 * Response: Slack requires a reply inside 3 seconds. Both handlers stay
 * synchronous (DB reads + a single Temporal signal dispatch, both far under the
 * budget). If a handler is ever given a slow path it should return an empty
 * 200 OK here and POST the payload to `response_url` in the background instead.
 */
export async function POST(req: NextRequest): Promise<Response> {
  const signature = req.headers.get("x-slack-signature");
  const timestamp = req.headers.get("x-slack-request-timestamp");
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!signature || !timestamp || !secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await req.text();

  // Signature verification first (Task 166 utility) — no parsing, no DB on failure.
  if (!verifySlackRequest(rawBody, timestamp, signature, secret)) {
    return NextResponse.json({ error: "Unauthorized: Invalid Slack signature" }, { status: 401 });
  }

  const form = new URLSearchParams(rawBody);
  const teamId = form.get("team_id");
  const command = form.get("command");
  const text = form.get("text") ?? "";
  const responseUrl = form.get("response_url");

  if (!teamId || !command || !responseUrl) {
    return NextResponse.json(
      { error: "Bad Request: missing team_id, command, or response_url" },
      { status: 400 }
    );
  }

  // team_id → org_id is the single trust bridge for tenant isolation.
  const installations = await db
    .select({
      orgId: slackInstallations.orgId,
      botTokenEncrypted: slackInstallations.botTokenEncrypted,
    })
    .from(slackInstallations)
    .where(eq(slackInstallations.teamId, teamId))
    .limit(2);
  const installation = installations.length === 1 ? installations[0] : undefined;

  if (!installation) {
    return NextResponse.json({
      response_type: "ephemeral",
      blocks: [
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: "This Slack workspace is not connected to DevOrbit. Ask an admin to install the integration from the DevOrbit dashboard.",
          },
        },
      ],
    });
  }

  const response = await routeSlackCommand({
    orgId: installation.orgId,
    botTokenEncrypted: installation.botTokenEncrypted,
    teamId,
    command,
    text,
    responseUrl,
    userId: form.get("user_id") ?? undefined,
  });

  // ponytail: synchronous reply. Slack's 3s ceiling is comfortably met by DB + one signal.
  return NextResponse.json(response);
}
