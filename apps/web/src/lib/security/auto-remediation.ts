import { db, remediationTasks, type GuardrailLogSeverity } from "@/db";
import { startAutoFixWorkflow } from "@/lib/temporal";

export interface TriggerAutoRemediationInput {
  orgId: string;
  repoId: string;
  guardrailLogId: string;
  severity?: GuardrailLogSeverity | string | null;
  filePath?: string | null;
  violationMessage?: string | null;
}

export interface TriggerAutoRemediationResult {
  triggered: boolean;
  taskId?: string;
  reason?: "not_critical" | "already_exists" | "error";
}

/**
 * Task 114: enqueues the AutoFixWorkflow for a *critical* guardrail violation.
 *
 * Guarantees:
 * 1. Critical-only: violations below critical severity are ignored (no row, no workflow).
 * 2. One task per violation: the unique index on guardrail_log_id makes duplicate
 *    triggers idempotent (ON CONFLICT DO NOTHING).
 * 3. Never throws: auto-remediation is best-effort and must not break violation logging.
 */
export async function triggerAutoRemediation(
  input: TriggerAutoRemediationInput
): Promise<TriggerAutoRemediationResult> {
  const severity = (input.severity ?? "").toLowerCase().trim();
  if (severity !== "critical" && severity !== "strict") {
    return { triggered: false, reason: "not_critical" };
  }

  try {
    const inserted = await db
      .insert(remediationTasks)
      .values({
        orgId: input.orgId,
        repoId: input.repoId,
        guardrailLogId: input.guardrailLogId,
        status: "pending",
      })
      .onConflictDoNothing({ target: remediationTasks.guardrailLogId })
      .returning({ id: remediationTasks.id });

    // Unique conflict => a remediation task already exists for this violation.
    if (!inserted || inserted.length === 0) {
      return { triggered: false, reason: "already_exists" };
    }

    await startAutoFixWorkflow({
      taskId: inserted[0].id,
      guardrailLogId: input.guardrailLogId,
      repoId: input.repoId,
      orgId: input.orgId,
      filePath: input.filePath ?? undefined,
      violationMessage: input.violationMessage ?? undefined,
    });

    return { triggered: true, taskId: inserted[0].id };
  } catch (error) {
    console.warn("[Auto-Remediation] Non-blocking trigger error:", error);
    return { triggered: false, reason: "error" };
  }
}
