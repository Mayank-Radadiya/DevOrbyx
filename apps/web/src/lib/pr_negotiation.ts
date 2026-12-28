import { and, asc, eq, sql } from "drizzle-orm";
import { db, embeddings, guardrails, prNegotiationQueue, runs } from "@/db";
import { signalRunWorkflow } from "./temporal";
import { logAuditAction } from "./audit-logger";

export const NEGOTIATION_SWEEP_LIMIT = 25;

/**
 * Task 172 — Standing-rule cues. A review comment that prescribes future
 * behavior ("always …", "never …", "use X not Y", …) is a persistent
 * convention, not one-off feedback.
 */
const STANDING_RULE_PATTERNS: RegExp[] = [
  /\balways\b/i,
  /\bnever\b/i,
  /\bfrom now on\b/i,
  /\binstead of\b/i,
  /\buse\s+.+\s+not\s+/i,
  /\bdon't use\b/i,
  /\bdo not use\b/i,
  /\bno more\b/i,
  /\bmake sure to\b/i,
];

/** Pure: does this comment state a standing rule? (unit-tested, no DB). */
export function isStandingRuleCandidate(body: string): boolean {
  const text = body.trim();
  if (text.length < 20 || text.length > 2000) return false;
  return STANDING_RULE_PATTERNS.some((re) => re.test(text));
}

/**
 * Task 172 — Persist a standing rule two ways:
 * 1. Project Brain embedding row with chunk_type `standing_rule` (spec store).
 *    Vector is a neutral unit basis vector — keyword-exact retrieval via
 *    getStandingRules() needs no similarity math.
 *    // ponytail: zero-cost placeholder vector; replace with real embedder
 *    // call (apps/api embedder) when negotiation volume justifies it.
 * 2. Active guardrails row so existing prompt assembly
 *    (fetch_active_guardrails) enforces it unprompted in future runs.
 */
export async function storeStandingRule(args: {
  orgId: string;
  repoId: string;
  rule: string;
  author: string;
  sourceUrl: string | null;
}): Promise<{ embeddingId: string; guardrailId: string }> {
  const rule = args.rule.trim().slice(0, 2000);
  const unitVector = `[${["1", ...Array(1535).fill("0")].join(",")}]`;

  const [emb] = await db
    .insert(embeddings)
    .values({
      repoId: args.repoId,
      chunkType: "standing_rule",
      filePath: ".devorbit/standing-rules",
      chunkText: rule,
      embedding: unitVector as unknown as number[],
      metadata: { source: "pr-negotiation", author: args.author, url: args.sourceUrl },
    })
    .returning({ id: embeddings.id });

  // Idempotent mirror: same rule text never duplicates the guardrail.
  const existing = await db
    .select({ id: guardrails.id })
    .from(guardrails)
    .where(
      and(
        eq(guardrails.orgId, args.orgId),
        eq(guardrails.repoId, args.repoId),
        eq(guardrails.description, rule)
      )
    )
    .limit(1);

  if (existing[0]) {
    return { embeddingId: emb.id, guardrailId: existing[0].id };
  }

  const [gr] = await db
    .insert(guardrails)
    .values({
      orgId: args.orgId,
      repoId: args.repoId,
      name: `standing-rule: ${rule.slice(0, 80)}`,
      description: rule,
      severity: "warning",
      isActive: true,
    })
    .returning({ id: guardrails.id });

  return { embeddingId: emb.id, guardrailId: gr.id };
}

/** Keyword-exact standing rules for a repo (no vector math needed). */
export async function getStandingRules(repoId: string): Promise<string[]> {
  const rows = await db
    .select({ text: embeddings.chunkText })
    .from(embeddings)
    .where(and(eq(embeddings.repoId, repoId), eq(embeddings.chunkType, "standing_rule")))
    .orderBy(asc(embeddings.createdAt))
    .limit(100);
  return rows.map((r) => r.text);
}

export interface NegotiationProcessResult {
  queueId: string;
  outcome: "steered" | "needs_new_run" | "standing_rule_only" | "skipped" | "failed";
  detail?: string;
}

/**
 * Task 171 — AI PR negotiation processor.
 * - Run still awaiting_approval → steer it with reviewer feedback via the
 *   existing `edit_plan` signal. Plan regeneration re-runs governance gates,
 *   so Gate B re-checks the new diff by construction.
 * - Run past approval/terminal → mark needs_new_run; maintainer dispatches a
 *   rerun (fix lands as an updated commit on the same PR branch).
 * - Standing-rule candidates persist via storeStandingRule either way.
 */
export async function processQueuedNegotiation(queueId: string): Promise<NegotiationProcessResult> {
  const [item] = await db
    .select()
    .from(prNegotiationQueue)
    .where(eq(prNegotiationQueue.id, queueId))
    .limit(1);

  if (!item || item.status !== "queued") {
    return { queueId, outcome: "skipped", detail: "not queued" };
  }

  const fail = async (detail: string): Promise<NegotiationProcessResult> => {
    await db
      .update(prNegotiationQueue)
      .set({ status: "failed", updatedAt: sql`now()` })
      .where(eq(prNegotiationQueue.id, queueId));
    return { queueId, outcome: "failed", detail };
  };

  try {
    let standingRule = false;
    if (isStandingRuleCandidate(item.commentBody)) {
      await storeStandingRule({
        orgId: item.orgId,
        repoId: item.repoId,
        rule: item.commentBody,
        author: item.commentAuthor,
        sourceUrl: item.commentUrl,
      });
      standingRule = true;
    }

    if (!item.runId) {
      await db
        .update(prNegotiationQueue)
        .set({ status: standingRule ? "done" : "skipped", updatedAt: sql`now()` })
        .where(eq(prNegotiationQueue.id, queueId));
      return {
        queueId,
        outcome: standingRule ? "standing_rule_only" : "skipped",
        detail: "no linked run",
      };
    }

    const [run] = await db
      .select({ id: runs.id, status: runs.status })
      .from(runs)
      .where(eq(runs.id, item.runId))
      .limit(1);

    if (!run) return await fail("linked run missing");

    if (run.status === "awaiting_approval") {
      await signalRunWorkflow(
        run.id,
        "edit_plan",
        `PR reviewer feedback (@${item.commentAuthor}): ${item.commentBody}`,
        null
      );
      await db
        .update(prNegotiationQueue)
        .set({ status: "done", updatedAt: sql`now()` })
        .where(eq(prNegotiationQueue.id, queueId));
      await logAuditAction({
        orgId: item.orgId,
        actorId: null,
        action: "pr.negotiation_steered",
        targetType: "run",
        targetId: run.id,
        metadata: { queueId, prNumber: item.prNumber },
      });
      return { queueId, outcome: "steered" };
    }

    await db
      .update(prNegotiationQueue)
      .set({ status: "needs_new_run", updatedAt: sql`now()` })
      .where(eq(prNegotiationQueue.id, queueId));
    return {
      queueId,
      outcome: standingRule ? "standing_rule_only" : "needs_new_run",
      detail: `run status ${run.status}`,
    };
  } catch (error) {
    console.error("[PR Negotiation] process failed:", error);
    return await fail(error instanceof Error ? error.message : "unknown error");
  }
}

/** Drain oldest queued rows (cron sweep + inline best-effort after enqueue). */
export async function sweepNegotiationQueue(limit = NEGOTIATION_SWEEP_LIMIT) {
  const rows = await db
    .select({ id: prNegotiationQueue.id })
    .from(prNegotiationQueue)
    .where(eq(prNegotiationQueue.status, "queued"))
    .orderBy(asc(prNegotiationQueue.createdAt))
    .limit(limit);
  const outcomes: NegotiationProcessResult[] = [];
  for (const row of rows) {
    outcomes.push(await processQueuedNegotiation(row.id));
  }
  return outcomes;
}
