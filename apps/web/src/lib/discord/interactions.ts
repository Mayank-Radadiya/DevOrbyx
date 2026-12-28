import { createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { accounts, db, orgMemberships, repos, runs, users } from "@/db";
import { hasRequiredRole, isValidUuid } from "@/lib/rbac";
import { signalRunWorkflow } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";

// Discord interaction types (no SDK — two integers and a signature).
export const DISCORD_PING = 1;
export const DISCORD_PONG = 1;
export const DISCORD_MESSAGE_COMPONENT = 3;
export const DISCORD_UPDATE_MESSAGE = 7;
export const DISCORD_EPHEMERAL_FLAG = 64;

// DER prefix wrapping a 32-byte raw Ed25519 key into SPKI for node:crypto.
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

/**
 * Task 177 — verifies Discord's Ed25519 request signature over
 * `timestamp + rawBody`. Stdlib only, no tweetnacl.
 */
export function verifyDiscordRequest(args: {
  publicKeyHex: string;
  signatureHex: string;
  timestamp: string;
  rawBody: string;
}): boolean {
  try {
    const publicKey = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(args.publicKeyHex, "hex")]),
      format: "der",
      type: "spki",
    });
    return verify(
      null,
      Buffer.from(args.timestamp + args.rawBody, "utf8"),
      publicKey,
      Buffer.from(args.signatureHex, "hex")
    );
  } catch {
    return false;
  }
}

const discordUserSchema = z.object({
  id: z.string().min(1).max(64),
  username: z.string().max(255).optional(),
});

const interactionSchema = z.object({
  type: z.number(),
  data: z
    .object({ custom_id: z.string().max(256).optional(), component_type: z.number().optional() })
    .optional(),
  member: z.object({ user: discordUserSchema }).passthrough().optional(),
  user: discordUserSchema.optional(),
});

export type DiscordInteraction = z.infer<typeof interactionSchema>;

export interface ApprovalAction {
  action: "approve" | "reject";
  runId: string;
  orgId: string;
}

/**
 * Button identity: `devorbit:approve:<runId>:<orgId>`. UUIDs validated —
 * a forged or truncated custom_id never reaches the DB.
 */
export function parseApprovalCustomId(customId: string): ApprovalAction | null {
  const m = /^devorbit:(approve|reject):([^:]+):([^:]+)$/.exec(customId ?? "");
  if (!m || !isValidUuid(m[2]!) || !isValidUuid(m[3]!)) return null;
  return { action: m[1] as "approve" | "reject", runId: m[2]!, orgId: m[3]! };
}

export function customIdFor(a: ApprovalAction): string {
  return `devorbit:${a.action}:${a.runId}:${a.orgId}`;
}

export interface DiscordMessage {
  content: string;
  components?: Array<{
    type: 1;
    components: Array<{
      type: 2;
      style: 3 | 4;
      label: string;
      custom_id: string;
    }>;
  }>;
}

/**
 * Task 177 — approval request message: plan summary + cost with
 * Approve / Reject buttons carrying the signed-by-construction custom_id.
 */
export function buildApprovalMessage(args: {
  title: string;
  planSummary: string;
  estimatedCost: string;
  runId: string;
  orgId: string;
}): DiscordMessage {
  const summary =
    args.planSummary.length > 1500 ? `${args.planSummary.slice(0, 1500)}…` : args.planSummary;
  return {
    content: `**Approval requested: ${args.title}**\n${summary}\n*Estimated cost: ${args.estimatedCost}*`,
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: 3,
            label: "Approve",
            custom_id: customIdFor({ action: "approve", runId: args.runId, orgId: args.orgId }),
          },
          {
            type: 2,
            style: 4,
            label: "Reject",
            custom_id: customIdFor({ action: "reject", runId: args.runId, orgId: args.orgId }),
          },
        ],
      },
    ],
  };
}

/**
 * Outbound post to a caller-provided Discord webhook URL (e.g. a channel
 * webhook configured by the org). No per-org bot-token storage needed.
 */
export async function postDiscordApprovalMessage(
  webhookUrl: string,
  message: DiscordMessage
): Promise<void> {
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: message.content, components: message.components ?? [] }),
  });
  if (!res.ok) {
    const err = new Error(`Discord webhook POST failed: HTTP ${res.status}`) as Error & {
      retryable?: boolean;
    };
    err.retryable = res.status === 429 || res.status >= 500;
    throw err;
  }
}

/** Discord user → DevOrbit user via the linked `discord` OAuth account. */
export async function resolveDiscordUser(
  discordUserId: string
): Promise<{ userId: string } | null> {
  const [link] = await db
    .select({ userId: accounts.userId })
    .from(accounts)
    .where(and(eq(accounts.providerId, "discord"), eq(accounts.accountId, discordUserId)))
    .limit(1);
  if (!link) return null;
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, link.userId), isNull(users.deletedAt)))
    .limit(1);
  return user ? { userId: user.id } : null;
}

function ephemeral(content: string) {
  return { type: 4, data: { content, flags: DISCORD_EPHEMERAL_FLAG } };
}

/**
 * Task 177 — button-click handler. Mirrors the Slack actions route:
 * tenant-scoped run lookup, Maintainer+ role check on the mapped user,
 * then the same Task 70 Temporal signal all channels converge on.
 */
export async function handleDiscordInteraction(
  interaction: DiscordInteraction
): Promise<Record<string, unknown>> {
  if (interaction.type === DISCORD_PING) return { type: DISCORD_PONG };
  if (interaction.type !== DISCORD_MESSAGE_COMPONENT) return ephemeral("Unknown interaction.");

  const action = parseApprovalCustomId(interaction.data?.custom_id ?? "");
  if (!action) return ephemeral("Unknown button.");

  const discordUserId = interaction.member?.user?.id ?? interaction.user?.id;
  const discordUsername =
    interaction.member?.user?.username ?? interaction.user?.username ?? "unknown";
  if (!discordUserId) return ephemeral("Could not identify you.");

  const member = await resolveDiscordUser(discordUserId);
  if (!member) return ephemeral("Link your Discord account to DevOrbit first.");
  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, action.orgId), eq(orgMemberships.userId, member.userId)))
    .limit(1);
  if (!membership || !hasRequiredRole(membership.role, "maintainer")) {
    return ephemeral("Not authorized: Maintainer role required.");
  }

  const [row] = await db
    .select({
      id: runs.id,
      status: runs.status,
      temporalWorkflowId: runs.temporalWorkflowId,
      orgId: repos.orgId,
    })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(eq(runs.id, action.runId))
    .limit(1);
  if (!row || row.orgId !== action.orgId) return ephemeral("Run not found.");
  if (row.status !== "awaiting_approval") {
    return {
      type: DISCORD_UPDATE_MESSAGE,
      data: {
        content: `Run is no longer awaiting approval (status: ${row.status}).`,
        components: [],
      },
    };
  }

  try {
    await signalRunWorkflow(
      row.temporalWorkflowId || row.id,
      action.action === "approve" ? "approve" : "reject",
      member.userId
    );
  } catch (error: unknown) {
    const err = error as { name?: string };
    if (err?.name === "WorkflowNotFoundError") {
      return {
        type: DISCORD_UPDATE_MESSAGE,
        data: { content: "Run workflow is no longer active.", components: [] },
      };
    }
    throw error;
  }

  if (action.action === "approve") {
    await db
      .update(runs)
      .set({ status: "approved", approvedByUserId: member.userId, updatedAt: new Date() })
      .where(eq(runs.id, row.id));
  } else {
    await db
      .update(runs)
      .set({
        status: "rejected",
        rejectionReason: `Rejected via Discord by @${discordUsername}`,
        updatedAt: new Date(),
      })
      .where(eq(runs.id, row.id));
  }

  try {
    await logAuditAction({
      orgId: row.orgId,
      actorId: member.userId,
      action: action.action === "approve" ? "run.approved" : "run.rejected",
      targetType: "run",
      targetId: row.id,
      metadata: { via: "discord", discord_user: discordUsername },
    });
  } catch {
    // Non-fatal: signal already delivered.
  }

  const verb = action.action === "approve" ? "Approved" : "Rejected";
  return {
    type: DISCORD_UPDATE_MESSAGE,
    data: { content: `${verb} by @${discordUsername}.`, components: [] },
  };
}

export function parseInteraction(body: unknown): DiscordInteraction | null {
  const parsed = interactionSchema.safeParse(body);
  return parsed.success ? parsed.data : null;
}

/** Test helper — signs a body with a fresh keypair (never ships a real key). */
export function signTestInteraction(
  timestamp: string,
  rawBody: string
): {
  publicKeyHex: string;
  signatureHex: string;
} {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" });
  // ponytail: test-only DER strip, mirrors the SPKI prefix verify() adds.
  const publicKeyHex = Buffer.from(raw).subarray(-32).toString("hex");
  const signatureHex = sign(null, Buffer.from(timestamp + rawBody, "utf8"), privateKey).toString(
    "hex"
  );
  return { publicKeyHex, signatureHex };
}
