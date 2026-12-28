import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, issues, repos, runs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { startRunWorkflow } from "@/lib/temporal";
import { isValidUuid } from "@/lib/rbac";
import { checkMultiRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

const rerunSchema = z.object({
  modelName: z.string().min(1).max(64).optional(),
});

function resolveTargetRepoId(raw: string | string[] | undefined): string | null {
  if (!raw) return null;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return isValidUuid(value) ? value : null;
}

/**
 * Task 109 — Rerun: copy a source run's linked issue into a fresh queued run
 * and start its workflow. Optionally overrides the model used.
 */
export const POST = withRole("maintainer", async (req: NextRequest, { user, orgId, params }) => {
  // Rate limiting (Task 150): Restrict frequency of new run dispatch requests
  if (req.headers.get("x-ratelimit-checked") !== "true") {
    const rlResult = await checkMultiRateLimit([
      { key: `user:${user.id}`, tier: "run_creation", type: "user" },
      { key: `org:${orgId}`, tier: "run_creation", type: "org" },
    ]);

    if (!rlResult.allowed) {
      return createRateLimitResponse(
        rlResult,
        "Rate limit exceeded for run creation. Please wait before dispatching new runs."
      );
    }
  }
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  const runId = resolveTargetRepoId(resolved.runId);
  if (!repoId || !runId) {
    return NextResponse.json({ error: "Invalid identifiers" }, { status: 400 });
  }

  const parsed = rerunSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed" }, { status: 400 });
  }

  const [source] = await db
    .select({ id: runs.id, issueId: runs.issueId })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(and(eq(runs.id, runId), eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);

  if (!source) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if (!source.issueId) {
    return NextResponse.json(
      { error: "Source run has no linked issue to rerun from" },
      { status: 409 }
    );
  }

  const [issue] = await db
    .select({ id: issues.id, title: issues.title, body: issues.body })
    .from(issues)
    .where(and(eq(issues.id, source.issueId), eq(issues.repoId, repoId)))
    .limit(1);

  if (!issue) {
    return NextResponse.json({ error: "Source issue no longer exists" }, { status: 409 });
  }

  try {
    const [run] = await db
      .insert(runs)
      .values({
        repoId,
        issueId: issue.id,
        status: "queued",
        triggeredByUserId: user.id,
        modelName: parsed.data.modelName ?? undefined,
      })
      .returning({ id: runs.id });

    const handle = await startRunWorkflow({
      runId: run.id,
      repoId,
      orgId,
      title: issue.title,
      body: issue.body ?? "",
      issueId: issue.id,
      triggeredByUserId: user.id,
    });

    await db.update(runs).set({ temporalWorkflowId: handle.workflowId }).where(eq(runs.id, run.id));

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "run.rerun",
      targetType: "run",
      targetId: run.id,
      metadata: { sourceRunId: runId },
    });

    return NextResponse.json({ success: true, runId: run.id }, { status: 201 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to start rerun", details: err?.message || "Internal error" },
      { status: 500 }
    );
  }
});
