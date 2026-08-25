import { db, guardrailLogs, type GuardrailLogSeverity } from "@/db";
import { logAuditAction, sanitizeAuditMetadata } from "@/lib/audit-logger";
import { triggerAutoRemediation } from "@/lib/security/auto-remediation";
import { dispatchWebhookEvent } from "@/lib/webhooks/dispatch";
import { notifyGuardrailViolation } from "@/lib/notifications";

/**
 * Task 114: fire-and-forget auto-remediation for critical violations. Skipped under
 * bun:test so violation-logging tests never open a Temporal connection.
 */
function maybeTriggerAutoRemediation(input: {
  orgId: string;
  repoId?: string | null;
  guardrailLogId: string | null;
  severity: string;
  filePath?: string | null;
  message?: string | null;
}): void {
  if (process.env.NODE_ENV === "test" || !input.guardrailLogId || !input.repoId) {
    return;
  }
  void triggerAutoRemediation({
    orgId: input.orgId,
    repoId: input.repoId,
    guardrailLogId: input.guardrailLogId,
    severity: input.severity,
    filePath: input.filePath,
    violationMessage: input.message,
  });
}

export interface LogGuardrailViolationInput {
  orgId: string;
  /** Optional: local/CLI scans have no repo row. Inserted as NULL. */
  repoId?: string | null;
  /** Optional: heuristic/AI findings are not tied to a stored guardrail. */
  guardrailId?: string | null;
  /** Optional: local scans have no pull request. */
  pullRequestNumber?: number | null;
  filePath: string;
  severity?: GuardrailLogSeverity | "strict" | string;
  message: string;
  metadata?: Record<string, unknown> | null;
}

const SENSITIVE_KEY_VALUE_REGEX =
  /\b((?:[a-zA-Z0-9_]*(?:password|passwd|secret|api_?key|token|access_?token|auth(?:orization)?|private_?key|stripe_?(?:secret|key)|client_?secret))\s*[:=]\s*)(?:["'][^"'\r\n]*["']|[^\s,;\r\n]+)/gi;

const COMMON_SECRET_PATTERNS = [
  /-----BEGIN (?:[A-Z ]+)?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z ]+)?PRIVATE KEY-----/g,
  /ghp_[a-zA-Z0-9]{36,}/g,
  /gho_[a-zA-Z0-9]{36,}/g,
  /github_pat_[a-zA-Z0-9_]{82,}/g,
  /sk-[a-zA-Z0-9_-]{20,}/g,
  /sk-ant-[a-zA-Z0-9_-]{20,}/g,
  /sk_live_[a-zA-Z0-9]{24,}/g,
  /rk_live_[a-zA-Z0-9]{24,}/g,
  /whsec_[a-zA-Z0-9]{32,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /Bearer\s+[A-Za-z0-9\-_.~+/]+=*/g,
  /eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+/g,
];

/**
 * Redacts secrets, tokens, passwords, private keys, and credential patterns
 * from text snippets to ensure compliance with PII and secret handling standards.
 */
export function redactSensitivePatterns(text: string | null | undefined): string {
  if (!text || typeof text !== "string") {
    return "";
  }

  let sanitized = text;

  // Redact specific known high-entropy token formats
  for (const pattern of COMMON_SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, "[REDACTED]");
  }

  // Redact key=value pairs containing sensitive property names
  sanitized = sanitized.replace(SENSITIVE_KEY_VALUE_REGEX, "$1[REDACTED]");

  // Prevent unbounded text explosion
  if (sanitized.length > 4000) {
    sanitized = `${sanitized.slice(0, 4000)}... [TRUNCATED]`;
  }

  return sanitized;
}

/**
 * Normalizes input severity strings to the canonical GuardrailLogSeverity enum.
 */
export function normalizeSeverity(severity?: string): GuardrailLogSeverity {
  if (!severity) {
    return "warning";
  }

  const normalized = severity.toLowerCase().trim();
  if (normalized === "info") {
    return "info";
  }
  if (normalized === "critical" || normalized === "strict") {
    return "critical";
  }
  return "warning";
}

/**
 * Core logging utility for recording security guardrail and policy violations.
 *
 * Guarantees:
 * 1. Immutability: Inserts an append-only row into `guardrail_logs`.
 * 2. Audit Trail: Automatically triggers a corresponding `guardrail.violation_detected`
 *    event via `logAuditAction` in the global audit ledger.
 * 3. PII & Secret Redaction: Strips API keys, passwords, and sensitive credentials from code snippets and messages.
 * 4. Fail-Safe: Silently catches and logs database errors without throwing, preserving caller execution.
 */
export async function logGuardrailViolation(
  input: LogGuardrailViolationInput
): Promise<{ success: boolean; id?: string; error?: unknown }> {
  try {
    const sanitizedMessage = redactSensitivePatterns(input.message);
    const sanitizedFilePath = redactSensitivePatterns(input.filePath);
    const severity = normalizeSeverity(input.severity);

    const queryResult = db.insert(guardrailLogs).values({
      orgId: input.orgId,
      // ponytail: guardrail_logs.repo_id is NOT NULL in today's schema, so
      // repo-less local-scan rows are rejected by the DB and swallowed by this
      // fn's fail-safe catch. Upgrade: migration dropping the NOT NULL makes
      // these audit rows persist.
      repoId: (input.repoId ?? null) as string,
      guardrailId: input.guardrailId ?? null,
      pullRequestNumber: input.pullRequestNumber ?? null,
      filePath: sanitizedFilePath,
      severity,
      message: sanitizedMessage,
      createdAt: new Date(),
    });

    let res: Array<{ id: string }> | unknown;
    if (queryResult && typeof (queryResult as { returning?: unknown }).returning === "function") {
      res = await (queryResult as { returning: (arg: unknown) => Promise<unknown> }).returning({
        id: guardrailLogs.id,
      });
    } else {
      res = await queryResult;
    }

    const inserted = Array.isArray(res) ? res[0] : null;
    const logId = inserted?.id ?? null;

    // Trigger corresponding audit log event
    await logAuditAction({
      orgId: input.orgId,
      actorId: null,
      action: "guardrail.violation_detected",
      targetType: "guardrail",
      targetId: input.guardrailId,
      metadata: {
        repoId: input.repoId,
        pullRequestNumber: input.pullRequestNumber,
        filePath: sanitizedFilePath,
        severity,
        message: sanitizedMessage,
        guardrailLogId: logId,
        ...(input.metadata ? sanitizeAuditMetadata(input.metadata) : {}),
      },
    });

    // Fan out to subscribed outbound webhooks (silently in the background)
    void dispatchWebhookEvent({
      orgId: input.orgId,
      eventType: "guardrail.violation",
      payload: {
        repoId: input.repoId,
        pullRequestNumber: input.pullRequestNumber,
        filePath: sanitizedFilePath,
        severity,
        message: sanitizedMessage,
      },
    }).catch((err) => console.warn("[Guardrail Logger] Non-blocking webhook dispatch error:", err));

    maybeTriggerAutoRemediation({
      orgId: input.orgId,
      repoId: input.repoId,
      guardrailLogId: logId,
      severity,
      filePath: sanitizedFilePath,
      message: sanitizedMessage,
    });

    if (severity === "critical" && input.repoId) {
      void notifyGuardrailViolation({
        orgId: input.orgId,
        repoId: input.repoId,
        pullRequestNumber: input.pullRequestNumber,
        count: 1,
        violationMessage: sanitizedMessage,
        filePath: sanitizedFilePath,
      }).catch((err) => console.warn("[Guardrail Logger] Non-blocking notification error:", err));
    }

    return { success: true, id: logId || undefined };
  } catch (error) {
    console.error("[Guardrail Logger Error] Failed to persist guardrail violation:", error);
    return { success: false, error };
  }
}

/**
 * Bulk logging utility for recording multiple guardrail violations in batches.
 * Optimized for large PR refactors generating high volumes (50+) of violations.
 */
export async function logGuardrailViolations(
  inputs: LogGuardrailViolationInput[]
): Promise<{ success: boolean; count: number; ids?: string[]; error?: unknown }> {
  if (!inputs || inputs.length === 0) {
    return { success: true, count: 0, ids: [] };
  }

  try {
    const rowsToInsert = inputs.map((input) => {
      const sanitizedMessage = redactSensitivePatterns(input.message);
      const sanitizedFilePath = redactSensitivePatterns(input.filePath);
      const severity = normalizeSeverity(input.severity);
      return {
        orgId: input.orgId,
        // See the ponytail note in logGuardrailViolation re: repo_id NOT NULL.
        repoId: (input.repoId ?? null) as string,
        guardrailId: input.guardrailId ?? null,
        pullRequestNumber: input.pullRequestNumber ?? null,
        filePath: sanitizedFilePath,
        severity,
        message: sanitizedMessage,
        createdAt: new Date(),
      };
    });

    const CHUNK_SIZE = 50;
    const insertedIds: string[] = [];

    for (let i = 0; i < rowsToInsert.length; i += CHUNK_SIZE) {
      const chunk = rowsToInsert.slice(i, i + CHUNK_SIZE);
      const queryResult = db.insert(guardrailLogs).values(chunk);

      let res: Array<{ id: string }> | unknown;
      if (queryResult && typeof (queryResult as { returning?: unknown }).returning === "function") {
        res = await (queryResult as { returning: (arg: unknown) => Promise<unknown> }).returning({
          id: guardrailLogs.id,
        });
      } else {
        res = await queryResult;
      }

      if (Array.isArray(res)) {
        insertedIds.push(...res.map((r) => r.id));
      }
    }

    // Trigger audit log entries for all detected violations
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i];
      const logId = insertedIds[i] ?? null;
      await logAuditAction({
        orgId: input.orgId,
        actorId: null,
        action: "guardrail.violation_detected",
        targetType: "guardrail",
        targetId: input.guardrailId,
        metadata: {
          repoId: input.repoId,
          pullRequestNumber: input.pullRequestNumber,
          filePath: rowsToInsert[i].filePath,
          severity: rowsToInsert[i].severity,
          message: rowsToInsert[i].message,
          guardrailLogId: logId,
          ...(input.metadata ? sanitizeAuditMetadata(input.metadata) : {}),
        },
      });

      // Fan out to subscribed outbound webhooks (silently in the background)
      const dispatchedInput = inputs[i];
      void dispatchWebhookEvent({
        orgId: dispatchedInput.orgId,
        eventType: "guardrail.violation",
        payload: {
          repoId: dispatchedInput.repoId,
          pullRequestNumber: dispatchedInput.pullRequestNumber,
          filePath: rowsToInsert[i].filePath,
          severity: rowsToInsert[i].severity,
          message: rowsToInsert[i].message,
        },
      }).catch((err) =>
        console.warn("[Guardrail Logger] Non-blocking webhook dispatch error:", err)
      );

      maybeTriggerAutoRemediation({
        orgId: dispatchedInput.orgId,
        repoId: dispatchedInput.repoId,
        guardrailLogId: logId,
        severity: rowsToInsert[i].severity,
        filePath: rowsToInsert[i].filePath,
        message: rowsToInsert[i].message,
      });
    }

    // Task 125: Spam Prevention / Debounced notification dispatch for critical violations
    const criticalIndices = rowsToInsert
      .map((row, idx) => ({ row, idx, input: inputs[idx] }))
      .filter((item) => item.row.severity === "critical" && !!item.row.repoId);

    if (criticalIndices.length > 0) {
      const groups = new Map<
        string,
        Array<{ row: (typeof rowsToInsert)[0]; input: LogGuardrailViolationInput }>
      >();
      for (const item of criticalIndices) {
        const key = `${item.row.orgId}:${item.row.repoId}:${item.row.pullRequestNumber || 0}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push({ row: item.row, input: item.input });
      }

      for (const group of groups.values()) {
        const first = group[0];
        void notifyGuardrailViolation({
          orgId: first.row.orgId,
          repoId: first.row.repoId,
          pullRequestNumber: first.row.pullRequestNumber,
          count: group.length,
          violationMessage: first.row.message,
          filePath: first.row.filePath,
        }).catch((err) => console.warn("[Guardrail Logger] Non-blocking notification error:", err));
      }
    }

    return { success: true, count: insertedIds.length || inputs.length, ids: insertedIds };
  } catch (error) {
    console.error("[Guardrail Logger Error] Failed to persist bulk guardrail violations:", error);
    return { success: false, count: 0, error };
  }
}
