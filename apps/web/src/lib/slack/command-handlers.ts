import { and, desc, eq } from "drizzle-orm";
import { db, agentEventLogs, issues, repos, runs } from "@/db";
import { cancelRunWorkflow } from "@/lib/temporal";
import { hasRequiredRole, isValidUuid, type OrgRole } from "@/lib/rbac";
import { resolveSlackUserToMember } from "./user-mapping";
import { truncateBlockText, type SlackBlock } from "./blocks";

/** Ephemeral message shown when a run id is invalid or outside the caller's org. */
export const RUN_NOT_FOUND_TEXT = "Run not found or unauthorized.";

export interface SlackCommandContext {
  /** DevOrbit org resolved from the Slack team_id (never trust the raw team). */
  orgId: string;
  teamId: string;
  botTokenEncrypted: string;
  command: string;
  text: string;
  responseUrl: string;
  userId?: string;
}

export interface SlackCommandResponse {
  response_type: "ephemeral";
  blocks: SlackBlock[];
}

function ephemeralText(text: string): SlackCommandResponse {
  return {
    response_type: "ephemeral",
    blocks: [{ type: "section", text: { type: "mrkdwn", text } }],
  };
}

/**
 * Routes a parsed slash-command payload to its handler.
 *
 * Cross-tenant enforcement: run lookups always filter `repos.org_id = orgId`,
 * where orgId is resolved from the Slack team via slack_installations — a user
 * in Workspace A can never address a run that belongs to another org.
 */
export async function routeSlackCommand(ctx: SlackCommandContext): Promise<SlackCommandResponse> {
  const [sub, ...rest] = ctx.text.trim().split(/\s+/);
  const arg = (rest[0] ?? "").trim();

  switch (sub?.toLowerCase()) {
    case "status":
      if (!arg) return statusUsage();
      return withRunAccess(ctx, arg, "viewer", handleStatus);
    case "cancel":
      if (!arg) return cancelUsage();
      return withRunAccess(ctx, arg, "maintainer", handleCancel);
    case "help":
    case "":
    case undefined:
      return helpMessage();
    default:
      return ephemeralText(`Unknown command \`${sub}\`.\n\n${commandList()}`);
  }
}

async function withRunAccess(
  ctx: SlackCommandContext,
  runId: string,
  role: OrgRole,
  handler: (orgId: string, runId: string) => Promise<SlackCommandResponse>
): Promise<SlackCommandResponse> {
  if (!isValidUuid(runId) || !ctx.userId) return ephemeralText(RUN_NOT_FOUND_TEXT);
  const member = await resolveSlackUserToMember({
    orgId: ctx.orgId,
    botTokenEncrypted: ctx.botTokenEncrypted,
    slackUserId: ctx.userId,
  });
  if (!member || !hasRequiredRole(member.role, role)) return ephemeralText(RUN_NOT_FOUND_TEXT);
  return handler(ctx.orgId, runId);
}

async function handleStatus(orgId: string, runId: string): Promise<SlackCommandResponse> {
  const [row] = await db
    .select({
      id: runs.id,
      status: runs.status,
      repoFullName: repos.fullName,
      issueNumber: issues.githubIssueNumber,
      issueTitle: issues.title,
      modelName: runs.modelName,
      totalCost: runs.totalCost,
      prUrl: runs.prUrl,
      updatedAt: runs.updatedAt,
    })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .leftJoin(issues, eq(runs.issueId, issues.id))
    .where(and(eq(runs.id, runId), eq(repos.orgId, orgId)))
    .limit(1);

  if (!row) return ephemeralText(RUN_NOT_FOUND_TEXT);

  // Events are scoped to orgId as well — defense in depth on output, not just the run check.
  const events = await db
    .select({
      eventType: agentEventLogs.eventType,
      summaryText: agentEventLogs.summaryText,
      timestamp: agentEventLogs.timestamp,
    })
    .from(agentEventLogs)
    .where(and(eq(agentEventLogs.runId, runId), eq(agentEventLogs.orgId, orgId)))
    .orderBy(desc(agentEventLogs.timestamp))
    .limit(20);

  return statusMessage(row, events);
}

async function handleCancel(orgId: string, runId: string): Promise<SlackCommandResponse> {
  // Ownership gate happens BEFORE any Temporal signal is dispatched.
  const [row] = await db
    .select({ id: runs.id })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(and(eq(runs.id, runId), eq(repos.orgId, orgId)))
    .limit(1);
  if (!row) return ephemeralText(RUN_NOT_FOUND_TEXT);

  try {
    await cancelRunWorkflow(runId);
  } catch (error) {
    // Workflow may already be terminal or Temporal briefly unreachable —
    // cancellation is best-effort, the run row will already reflect reality.
    console.warn(`[devorbit slash] cancel signal failed for run ${runId}`, error);
  }

  return ephemeralText(`Run ${runId} cancellation initiated.`);
}

interface StatusRow {
  id: string;
  status: string;
  repoFullName: string | null;
  issueNumber: number | null;
  issueTitle: string | null;
  modelName: string | null;
  totalCost: string | null;
  prUrl: string | null;
  updatedAt: Date;
}

interface StatusEvent {
  eventType: string;
  summaryText: string;
  timestamp: Date;
}

function statusMessage(row: StatusRow, events: StatusEvent[]): SlackCommandResponse {
  const runShort = row.id.slice(0, 8);
  const issue =
    row.issueNumber && row.issueTitle ? `#${row.issueNumber} ${row.issueTitle}` : "untracked";
  const cost = `$${Number(row.totalCost ?? 0).toFixed(2)}`;
  const lines = [
    `*Status:* \`${row.status}\``,
    `*Issue:* ${issue}`,
    `*Repo:* ${row.repoFullName ?? "—"}`,
    `*Model:* ${row.modelName ?? "unassigned"}`,
    `*Cost:* ${cost}`,
    `*Updated:* ${row.updatedAt.toISOString()}`,
  ];
  if (row.prUrl) lines.push(`*PR:* <${row.prUrl}>`);

  const blocks: SlackBlock[] = [
    { type: "header", text: { type: "plain_text", text: `Run ${runShort}` } },
  ];
  blocks.push({ type: "section", text: { type: "mrkdwn", text: lines.join("\n") } });

  if (events.length > 0) {
    blocks.push({ type: "divider" });
    blocks.push({ type: "section", text: { type: "mrkdwn", text: "*Recent activity*" } });
    for (const e of events.slice(0, 10)) {
      const when = e.timestamp.toISOString().replace("T", " ").slice(0, 19);
      blocks.push({
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: `\`${when}\` · ${e.eventType} — ${truncateBlockText(e.summaryText, 200)}`,
          },
        ],
      });
    }
  }
  return { response_type: "ephemeral", blocks };
}

const commandList = (): string =>
  [
    "`/devorbit status <run_id>` — check a run's current state, issue, and recent activity",
    "`/devorbit cancel <run_id>` — cancel a running workflow",
    "`/devorbit help` — show this help",
  ].join("\n");

function statusUsage(): SlackCommandResponse {
  return ephemeralText(`Usage: \`/devorbit status <run_id>\`\n\n${commandList()}`);
}

function cancelUsage(): SlackCommandResponse {
  return ephemeralText(`Usage: \`/devorbit cancel <run_id>\`\n\n${commandList()}`);
}

function helpMessage(): SlackCommandResponse {
  return {
    response_type: "ephemeral",
    blocks: [
      { type: "header", text: { type: "plain_text", text: "DevOrbit slash commands" } },
      {
        type: "section",
        text: { type: "mrkdwn", text: "Control AI agent runs right from Slack." },
      },
      { type: "section", text: { type: "mrkdwn", text: commandList() } },
    ],
  };
}
