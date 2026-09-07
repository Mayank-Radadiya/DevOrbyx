"use server";

import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import { consumeMagicLinkToken, ExpiredOrInvalidTokenError } from "@/lib/auth/magic-links";
import { signalRunWorkflow } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";

export interface RejectionActionState {
  status: "idle" | "pending" | "success" | "error" | "already_processed" | "expired";
  message?: string;
  runId?: string;
  runTitle?: string;
  repoName?: string;
  reason?: string;
}

/**
 * Server Action for single-use email magic-link rejection (Task 178).
 *
 * Confirms user intent, consumes the token, signals Temporal RunWorkflow ('reject'),
 * updates run state to 'rejected', and records an immutable audit log.
 */
export async function rejectRunAction(
  token: string,
  reason?: string,
  _prevState?: RejectionActionState,
  formData?: FormData
): Promise<RejectionActionState> {
  if (!token) {
    return {
      status: "expired",
      message: "Rejection token is missing or malformed.",
    };
  }

  const effectiveReason = reason ?? (formData?.get("reason") as string | undefined)?.trim() ?? "";

  // 1. Atomically consume token (guarantees single-use & verifies signature)
  let payload;
  try {
    payload = await consumeMagicLinkToken(token);
  } catch (err: unknown) {
    const message =
      err instanceof ExpiredOrInvalidTokenError ||
      (err as { name?: string })?.name === "ExpiredOrInvalidToken"
        ? (err as Error).message || "Token is expired or has already been used."
        : "Failed to validate rejection token.";
    return {
      status: "expired",
      message,
    };
  }

  if (payload.action !== "reject") {
    return {
      status: "error",
      message: `Invalid action for rejection link: expected "reject", got "${payload.action}".`,
    };
  }

  const { runId, orgId, userId } = payload;

  try {
    // 2. Fetch target run and verify organization isolation
    const [run] = await db
      .select({
        id: runs.id,
        status: runs.status,
        temporalWorkflowId: runs.temporalWorkflowId,
        repoId: runs.repoId,
        plan: runs.plan,
        repoName: repos.fullName,
      })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(and(eq(runs.id, runId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!run) {
      return {
        status: "error",
        message: "Run not found or access denied.",
      };
    }

    const planObj = run.plan as { summary?: string } | null;
    const title = planObj?.summary || run.repoName || "DevOrbit AI Run";

    if (run.status !== "awaiting_approval") {
      return {
        status: "already_processed",
        message: `Run is no longer awaiting approval (current status: ${run.status}).`,
        runId: run.id,
        runTitle: title,
        repoName: run.repoName,
      };
    }

    // 3. Signal Temporal RunWorkflow ('reject')
    const finalReason = effectiveReason || "Rejected via email magic link";
    try {
      await signalRunWorkflow(
        run.temporalWorkflowId || run.id,
        "reject",
        userId,
        effectiveReason || null
      );
    } catch (temporalErr: unknown) {
      const err = temporalErr as { name?: string; message?: string };
      if (err?.name === "WorkflowNotFoundError" || err?.message?.includes("not found")) {
        return {
          status: "already_processed",
          message: "Run workflow is no longer active in Temporal.",
          runId: run.id,
          runTitle: title,
          repoName: run.repoName,
        };
      }
      throw temporalErr;
    }

    // 4. Update run state in PostgreSQL
    await db
      .update(runs)
      .set({
        status: "rejected",
        rejectionReason: finalReason,
        updatedAt: new Date(),
      })
      .where(eq(runs.id, run.id));

    // 5. Append audit log entry
    try {
      await logAuditAction({
        orgId,
        actorId: userId,
        action: "run.rejected",
        targetType: "run",
        targetId: run.id,
        metadata: {
          via: "email_magic_link",
          repoId: run.repoId,
          reason: effectiveReason || null,
        },
      });
    } catch (auditErr) {
      console.warn("[MagicLink Rejection] Audit log failed:", auditErr);
    }

    return {
      status: "success",
      message: "Run has been rejected. Temporal execution halted.",
      runId: run.id,
      runTitle: title,
      repoName: run.repoName,
      reason: finalReason,
    };
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error("[MagicLink Rejection] Unexpected error during rejection:", error);
    return {
      status: "error",
      message: err?.message || "An unexpected error occurred while processing rejection.",
    };
  }
}
