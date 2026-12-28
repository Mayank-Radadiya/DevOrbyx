import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import {
  buildGateAApprovalBlocks,
  buildGateBApprovalBlocks,
  buildRunHaltedBlocks,
} from "@/lib/slack/blocks";
import { dispatchSlackMessage } from "@/lib/slack/dispatch";

export const dynamic = "force-dynamic";

const slackDispatchSchema = z.object({
  orgId: z.string().uuid("orgId must be a valid UUID"),
  runId: z.string().uuid("runId must be a valid UUID"),
  kind: z.enum(["gate_a", "gate_b", "halted"]),
  title: z.string().min(1).max(255).default("AI run"),
  planSummary: z.string().max(20000).optional().default(""),
  estimatedFiles: z.number().int().nonnegative().optional(),
  estimatedLines: z.number().int().nonnegative().optional(),
  changedFiles: z.array(z.string().max(512)).max(500).optional().default([]),
  shortstat: z.string().max(1024).optional().default(""),
  prUrl: z.string().max(2048).optional().default(""),
  reason: z.string().max(20000).optional().default(""),
  actionUrl: z.string().max(2048).optional().default(""),
});

/**
 * POST /api/internal/slack/dispatch
 *
 * Trusted-background-worker entrypoint (X-Internal-Secret gated) that builds
 * Task 165 Gate A/B Block Kit payloads and posts them to the org's default
 * Slack channel. Token decrypted inside dispatchSlackMessage at send moment;
 * plaintext tokens never cross Temporal history.
 */
export async function POST(req: NextRequest) {
  if (!process.env.INTERNAL_API_SECRET?.trim() || !verifyInternalApiSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid X-Internal-Secret header" },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = slackDispatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const p = parsed.data;
  try {
    if (p.kind === "gate_a") {
      const blocks = buildGateAApprovalBlocks({
        runId: p.runId,
        orgId: p.orgId,
        title: p.title,
        planSummary: p.planSummary,
        estimatedFiles: p.estimatedFiles,
        estimatedLines: p.estimatedLines,
        actionUrl: p.actionUrl || undefined,
      });
      const result = await dispatchSlackMessage(
        p.orgId,
        blocks,
        `Gate A approval requested: ${p.title}`
      );
      return NextResponse.json({ success: true, ...result }, { status: 200 });
    }
    if (p.kind === "gate_b") {
      const blocks = buildGateBApprovalBlocks({
        runId: p.runId,
        orgId: p.orgId,
        title: p.title,
        changedFiles: p.changedFiles,
        shortstat: p.shortstat || undefined,
        prUrl: p.prUrl || undefined,
        actionUrl: p.actionUrl || undefined,
      });
      const result = await dispatchSlackMessage(
        p.orgId,
        blocks,
        `Gate B approval requested: ${p.title}`
      );
      return NextResponse.json({ success: true, ...result }, { status: 200 });
    }
    const blocks = buildRunHaltedBlocks({
      title: p.title,
      reason: p.reason,
      actionUrl: p.actionUrl || undefined,
    });
    const result = await dispatchSlackMessage(p.orgId, blocks, `Run halted: ${p.title}`);
    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error) {
    const retryable = (error as { retryable?: boolean }).retryable === true;
    console.error("[slack dispatch]", error);
    return NextResponse.json(
      { error: "Failed to dispatch Slack message", retryable },
      { status: retryable ? 429 : 502 }
    );
  }
}
