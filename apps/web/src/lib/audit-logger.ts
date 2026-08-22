import { db, auditLogs } from "@/db";

export interface LogAuditActionParams {
  orgId: string;
  actorId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown> | null;
}

const SENSITIVE_KEY_PATTERN =
  /(?:token|secret|password|passwd|authorization|api_?key|stripe_?(?:secret|key|customer_id|subscription_id)|gh_?token|access_?token|refresh_?token|id_?token|client_?secret|cookie|private_?key|credit_?card|cvv|ssn)/i;

/**
 * Recursively sanitizes metadata to ensure no secrets or sensitive credentials
 * are accidentally serialized into the audit_logs JSONB column.
 */
export function sanitizeAuditMetadata(
  metadata: unknown,
  depth = 0
): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== "object" || depth > 5) {
    return null;
  }

  if (Array.isArray(metadata)) {
    return null;
  }

  const sanitized: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(metadata as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      sanitized[key] = "[REDACTED]";
      continue;
    }

    if (value === null || value === undefined) {
      sanitized[key] = value;
    } else if (typeof value === "object") {
      if (Array.isArray(value)) {
        sanitized[key] = value.map((item) => {
          if (item && typeof item === "object" && !Array.isArray(item)) {
            return sanitizeAuditMetadata(item, depth + 1);
          }
          return item;
        });
      } else {
        sanitized[key] = sanitizeAuditMetadata(value, depth + 1);
      }
    } else if (typeof value === "string" && value.length > 2000) {
      // Prevent unbounded payload sizes
      sanitized[key] = `${value.slice(0, 2000)}... [TRUNCATED]`;
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized;
}

/**
 * Reusable backend service for recording organization audit events.
 *
 * Guarantees:
 * 1. Fail-Safe: Silently inserts audit rows without throwing or interrupting the main request thread.
 * 2. System Actor Support: When actorId is null or omitted, records the event as a system action.
 * 3. Data Sanitization: Strips secrets and sensitive tokens from metadata payloads.
 * 4. Immutability: Inserts append-only records with current timestamp.
 */
export async function logAuditAction({
  orgId,
  actorId = null,
  action,
  targetType,
  targetId = null,
  metadata = null,
}: LogAuditActionParams): Promise<{ success: boolean; id?: string; error?: unknown }> {
  try {
    const sanitizedMeta = metadata ? sanitizeAuditMetadata(metadata) : null;

    const queryResult = db.insert(auditLogs).values({
      orgId,
      actorId: actorId || null,
      action,
      targetType,
      targetId: targetId ? String(targetId) : null,
      metadata: sanitizedMeta,
      createdAt: new Date(),
    });

    let res: Array<{ id: string }> | unknown;
    if (queryResult && typeof (queryResult as { returning?: unknown }).returning === "function") {
      res = await (queryResult as { returning: (arg: unknown) => Promise<unknown> }).returning({
        id: auditLogs.id,
      });
    } else {
      res = await queryResult;
    }

    const inserted = Array.isArray(res) ? res[0] : null;
    return { success: true, id: inserted?.id };
  } catch (error) {
    // Silent Failure: Log natively to server console, never crash user flow
    console.error("[Audit Logger Error] Failed to persist audit log entry:", error);
    return { success: false, error };
  }
}
