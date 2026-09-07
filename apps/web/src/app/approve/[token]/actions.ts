"use server";

import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import { consumeMagicLinkToken, ExpiredOrInvalidTokenError } from "@/lib/auth/magic-links";
import { signalRunWorkflow } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";

export interface ApprovalActionState {
  status: "idle" | "pending" | "success" | "error" | "already_processed" | "expired";
  message?: string;
  runId?: string;
  runTitle?: string;
  repoName?: string;
}

/**
 * Server Action for single-use email magic-link approval (Task 178).
 *
 * Atomically consumes the cryptographic token, verifies run state,
 * signals the Temporal RunWorkflow ('approve'), updates DB state to 'approved',
 * and records an immutable audit log.
 */
export async function approveRunAction(
  token: string,
  _prevState?: ApprovalActionState,
  _formData?: FormData
): Promise<ApprovalActionState> {
  if (!token) {
    return {
      status: "expired",
      message: "Approval token is missing or malformed.",
    };
  }

  // 1. Atomically consume token (guarantees single-use & verifies signature)
  let payload;
  try {
    payload = await consumeMagicLinkToken(token);
  } catch (err: unknown) {
    const message =
      err instanceof ExpiredOrInvalidTokenError ||
      (err as { name?: string })?.name === "ExpiredOrInvalidToken"
        ? (err as Error).message || "Token is expired or has already been used."
        : "Failed to validate approval token.";
    return {
      status: "expired",
      message,
    };
  }

  if (payload.action !== "approve") {
    return {
      status: "error",
      message: `Invalid action for approval link: expected "approve", got "${payload.action}".`,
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

    // 3. Signal Temporal RunWorkflow with the same contract as Task 70 & Task 176
    try {
      await signalRunWorkflow(run.temporalWorkflowId || run.id, "approve", userId);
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
        status: "approved",
        approvedByUserId: userId,
        updatedAt: new Date(),
      })
      .where(eq(runs.id, run.id));

    // 5. Append audit log entry
    try {
      await logAuditAction({
        orgId,
        actorId: userId,
        action: "run.approved",
        targetType: "run",
        targetId: run.id,
        metadata: {
          via: "email_magic_link",
          repoId: run.repoId,
        },
      });
    } catch (auditErr) {
      console.warn("[MagicLink Approval] Audit log failed:", auditErr);
    }

    return {
      status: "success",
      message: "Run has been approved successfully. Autonomous execution resumed.",
      runId: run.id,
      runTitle: title,
      repoName: run.repoName,
    };
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error("[MagicLink Approval] Unexpected error during approval:", error);
    return {
      status: "error",
      message: err?.message || "An unexpected error occurred while processing approval.",
    };
  }
}
