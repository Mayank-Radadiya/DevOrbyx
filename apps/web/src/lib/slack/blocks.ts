/** Task 165: Slack Block Kit builders for Gate A/B approvals + run-halted alerts. */

export const SLACK_TEXT_LIMIT = 3000;

export type SlackBlock = Record<string, unknown>;

export function truncateBlockText(text: string, limit = SLACK_TEXT_LIMIT): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 1)}…`;
}

function buttonValue(runId: string, orgId: string): string {
  return JSON.stringify({ runId, orgId });
}

function actionButtons(runId: string, orgId: string, approveActionId: string): SlackBlock {
  return {
    type: "actions",
    block_id: `gate_actions_${runId.slice(0, 8)}`,
    elements: [
      {
        type: "button",
        text: { type: "plain_text", text: "Approve", emoji: true },
        style: "primary",
        action_id: approveActionId,
        value: buttonValue(runId, orgId),
      },
      {
        type: "button",
        text: { type: "plain_text", text: "Reject", emoji: true },
        style: "danger",
        action_id: "reject_run",
        value: buttonValue(runId, orgId),
      },
      {
        type: "button",
        text: { type: "plain_text", text: "Take over", emoji: true },
        action_id: "takeover_run",
        value: buttonValue(runId, orgId),
      },
    ],
  };
}

export interface GateAParams {
  runId: string;
  orgId: string;
  title: string;
  planSummary: string;
  estimatedFiles?: number;
  estimatedLines?: number;
  actionUrl?: string;
}

export function buildGateAApprovalBlocks(params: GateAParams): SlackBlock[] {
  const summary = truncateBlockText(params.planSummary || "No plan summary available.");
  const meta: string[] = [];
  if (params.estimatedFiles !== undefined) meta.push(`Files: ~${params.estimatedFiles}`);
  if (params.estimatedLines !== undefined) meta.push(`Lines: ~${params.estimatedLines}`);
  const blocks: SlackBlock[] = [
    {
      type: "header",
      text: { type: "plain_text", text: "Gate A: Plan approval requested", emoji: true },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*${params.title || "AI run"}*\n${summary}${params.actionUrl ? `\n<${params.actionUrl}|Open run>` : ""}`,
      },
    },
  ];
  if (meta.length > 0) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: meta.join("  •  ") }],
    });
  }
  blocks.push(actionButtons(params.runId, params.orgId, "approve_gate_a"));
  return blocks;
}

export interface GateBParams {
  runId: string;
  orgId: string;
  title: string;
  changedFiles: string[];
  shortstat?: string;
  prUrl?: string;
  actionUrl?: string;
}

export function buildGateBApprovalBlocks(params: GateBParams): SlackBlock[] {
  const files = params.changedFiles.slice(0, 20).join("\n") || "No files listed.";
  const overflow =
    params.changedFiles.length > 20 ? `\n… and ${params.changedFiles.length - 20} more` : "";
  const body = truncateBlockText(
    `Changed files:\n${files}${overflow}${params.shortstat ? `\n\n${params.shortstat}` : ""}${
      params.prUrl ? `\n\n<${params.prUrl}|View PR>` : ""
    }${params.actionUrl ? `  •  <${params.actionUrl}|Open run>` : ""}`
  );
  return [
    {
      type: "header",
      text: { type: "plain_text", text: "Gate B: Code approval requested", emoji: true },
    },
    {
      type: "section",
      text: { type: "mrkdwn", text: `*${params.title || "AI run"}*\n${body}` },
    },
    actionButtons(params.runId, params.orgId, "approve_gate_b"),
  ];
}

export interface HaltedParams {
  title: string;
  reason: string;
  actionUrl?: string;
}

/** Task 166: strip interactive buttons so decisions can't double-fire. */
export function withoutActionBlocks(blocks: SlackBlock[]): SlackBlock[] {
  return blocks.filter((b) => b.type !== "actions");
}

/** Task 166: original blocks minus buttons plus "Action taken by @user" context. */
export function buildActionTakenBlocks(
  original: SlackBlock[],
  action: string,
  slackUsername: string
): SlackBlock[] {
  return [
    ...withoutActionBlocks(original),
    {
      type: "context",
      elements: [{ type: "mrkdwn", text: `Action '${action}' taken by @${slackUsername}` }],
    },
  ];
}

/** Task 166: stale-click state — run left awaiting_approval before the click. */
export function buildStaleStateBlocks(original: SlackBlock[], status: string): SlackBlock[] {
  return [
    ...withoutActionBlocks(original),
    {
      type: "context",
      elements: [
        { type: "mrkdwn", text: `Run is no longer awaiting approval (Current status: ${status}).` },
      ],
    },
  ];
}

export function buildRunHaltedBlocks(params: HaltedParams): SlackBlock[] {
  const reason = truncateBlockText(params.reason || "Run halted.");
  return [
    {
      type: "header",
      text: { type: "plain_text", text: "Run halted", emoji: true },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*${params.title || "AI run"}*\n${reason}${
          params.actionUrl ? `\n<${params.actionUrl}|Open run>` : ""
        }`,
      },
    },
  ];
}
