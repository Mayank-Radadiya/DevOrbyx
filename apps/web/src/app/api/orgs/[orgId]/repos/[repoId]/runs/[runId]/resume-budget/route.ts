import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, budgetCaps, orgs, repos, runs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { provisionOrgKey } from "@/lib/litellm-admin";
import { signalRunWorkflow } from "@/lib/temporal";
import { z } from "zod";

const resumeBudgetSchema = z.object({
  // Task 92: optionally raise the per-repo monthly cap before resuming.
  newCapAmount: z.number().positive().max(1_000_000).optional(),
});

function resolveTargetRepoId(raw: string | string[] | undefined): string | null {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && raw.length > 0) return raw[0];
  return null;
}

/**
 * Task 92 — Resume a budget-paused run. Sends the `resume_budget` signal so
 * the Temporal workflow continues the agent loop from its saved step count
 * instead of restarting (which would re-spend consumed budget).
 */
export const POST = withRole("maintainer", async (req, { user, orgId, userRole, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  const runId = resolveTargetRepoId(resolved.runId);
  if (!repoId || !runId) {
    return NextResponse.json({ error: "Invalid repository or run identifier" }, { status: 400 });
  }

  const [row] = await db
    .select({ id: runs.id, status: runs.status })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(and(eq(runs.id, runId), eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);

  if (!row) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }
  if (row.status !== "paused_budget_exceeded") {
    return NextResponse.json(
      { error: `Run is not budget-paused (current status: ${row.status})` },
      { status: 409 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = resumeBudgetSchema.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  // Task 92: raise the repo's per-repo monthly cap when requested, so the
  // resumed run does not immediately re-trip the same budget hook.
  if (parsed.data.newCapAmount !== undefined) {
    if (userRole !== "owner") {
      return NextResponse.json(
        { error: "Only organization owners can update budget caps" },
        { status: 403 }
      );
    }
    const updated = await db
      .update(budgetCaps)
      .set({ capAmount: String(parsed.data.newCapAmount), updatedAt: new Date() })
      .where(
        and(
          eq(budgetCaps.orgId, orgId),
          eq(budgetCaps.repoId, repoId),
          eq(budgetCaps.capType, "per_repo_monthly")
        )
      )
      .returning({ id: budgetCaps.id });
    if (updated.length === 0) {
      return NextResponse.json(
        { error: "No per-repo monthly budget cap exists for this repository" },
        { status: 404 }
      );
    }
  }

  try {
    // Task 161: ensure a fresh virtual key exists before resuming spend.
    const [org] = await db
      .select({ plan: orgs.plan, keyId: orgs.litellmKeyId, enc: orgs.litellmKeyEncrypted })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);
    if (org && (!org.keyId || !org.enc)) {
      await provisionOrgKey(orgId, org.plan).catch(() => undefined);
    }
    await signalRunWorkflow(runId, "resume_budget", user.id);
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (err?.name === "WorkflowNotFoundError") {
      return NextResponse.json({ error: "Run workflow is no longer active" }, { status: 409 });
    }
    throw error;
  }
  await db
    .update(runs)
    .set({ status: "executing", updatedAt: new Date() })
    .where(eq(runs.id, runId));
  await logAuditAction({
    orgId,
    actorId: user.id,
    action: "run.budget_resumed",
    targetType: "run",
    targetId: runId,
    metadata: { resumedBy: user.id },
  });

  return NextResponse.json({ success: true });
});
