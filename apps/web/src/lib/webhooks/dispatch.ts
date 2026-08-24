import { createHmac } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, webhookDeliveries, webhooks, type Webhook } from "@/db";
import { startWebhookDispatchWorkflow } from "@/lib/temporal";
import { isAllowedWebhookUrl, MAX_WEBHOOK_PAYLOAD_BYTES } from "@/lib/validations/webhook";

/**
 * Outbound Webhook Dispatcher
 *
 * Delivers real-time event payloads to organization-registered HTTP endpoints
 * (Slack, Discord, internal CI/CD pipelines) with HMAC-SHA256 request signing.
 *
 * Guarantees:
 * 1. SSRF Protection: URLs pointing at localhost / private / link-local ranges are never fetched.
 * 2. Strict Timeout: Each delivery aborts after 5 seconds (or 10s via Temporal) so a slow third-party
 *    endpoint can never hang the DevOrbit backend process.
 * 3. Observability: Every attempt (success or failure) is recorded in `webhook_deliveries`.
 * 4. Fail-Safe: Never throws — dispatch errors are logged and swallowed so callers
 *    (PR review pipeline, guardrail logger) remain unaffected.
 */

/** Hard timeout for outbound direct webhook POST requests. */
const WEBHOOK_TIMEOUT_MS = 5_000;

export const WEBHOOK_SIGNATURE_HEADER = "X-DevOrbit-Signature";

export interface DispatchWebhookEventInput {
  orgId: string;
  eventType: string;
  payload: Record<string, unknown>;
}

export interface DispatchResult {
  matched: number;
  delivered: number;
  failed: number;
}

/**
 * Checks if a webhook subscription list matches an event type, including wildcard '*' and aliases.
 */
export function isSubscribedToEvent(subscribedEvents: string[], eventType: string): boolean {
  if (!Array.isArray(subscribedEvents)) return false;
  if (subscribedEvents.includes("*")) return true;
  if (subscribedEvents.includes(eventType)) return true;

  const aliasMap: Record<string, string[]> = {
    "guardrail.violated": ["guardrail.violation", "guardrail.failed"],
    "guardrail.violation": ["guardrail.violated", "guardrail.failed"],
    "guardrail.failed": ["guardrail.violated", "guardrail.violation"],
    "remediation.completed": ["remediation.complete", "auto_fix.completed"],
    "remediation.complete": ["remediation.completed", "auto_fix.completed"],
    "pr.reviewed": ["pr_review.completed"],
    "pr_review.completed": ["pr.reviewed"],
  };

  const aliases = aliasMap[eventType] || [];
  return aliases.some((alias) => subscribedEvents.includes(alias));
}

/**
 * Computes the hex-encoded HMAC-SHA256 signature of a serialized JSON body
 * using the webhook's signing secret.
 */
export function signPayload(secret: string, body: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

/**
 * Queries the active webhooks in an org subscribed to the given event type (or '*')
 * with a URL that passes SSRF validation.
 */
async function findSubscribedWebhooks(orgId: string, eventType: string): Promise<Webhook[]> {
  const rows = await db
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.orgId, orgId), eq(webhooks.isActive, true)));

  return rows.filter((w) => Array.isArray(w.events) && isSubscribedToEvent(w.events, eventType));
}

/**
 * Records a delivery attempt (success or failure) into the observability ledger.
 */
async function logDelivery(params: {
  webhookId: string;
  eventType: string;
  success: boolean;
  statusCode: number | null;
  payload: Record<string, unknown>;
  responseBody: string | null;
}): Promise<void> {
  try {
    await db.insert(webhookDeliveries).values({
      webhookId: params.webhookId,
      eventType: params.eventType,
      success: params.success,
      statusCode: params.statusCode,
      payload: params.payload,
      responseBody:
        params.responseBody && params.responseBody.length > 2000
          ? `${params.responseBody.slice(0, 2000)}... [TRUNCATED]`
          : params.responseBody,
    });
  } catch (error) {
    console.error("[Webhook Dispatcher] Failed to record webhook delivery:", error);
  }
}

/**
 * Core dispatcher: fans an event out to every matching active webhook in the org.
 *
 * The outbound POST carries the envelope `{ event, data }` as its JSON body and an
 * `X-DevOrbit-Signature: sha256=<hmac>` header computed over the exact serialized
 * body so receivers can verify authenticity with their signing secret.
 */
export async function dispatchWebhookEvent(
  input: DispatchWebhookEventInput
): Promise<DispatchResult> {
  const result: DispatchResult = { matched: 0, delivered: 0, failed: 0 };

  try {
    const targets = await findSubscribedWebhooks(input.orgId, input.eventType);
    result.matched = targets.length;

    for (const webhook of targets) {
      // SSRF Protection: skip endpoints pointing at internal/private infrastructure
      if (!isAllowedWebhookUrl(webhook.url)) {
        console.warn(
          `[Webhook Dispatcher] Blocked dispatch to disallowed/internal URL for webhook ${webhook.id}`
        );
        await logDelivery({
          webhookId: webhook.id,
          eventType: input.eventType,
          success: false,
          statusCode: null,
          payload: input.payload,
          responseBody: "Blocked: URL points to a private or disallowed host",
        });
        result.failed += 1;
        continue;
      }

      // Payload size guard: keep deliveries lightweight (<1MB)
      const body = JSON.stringify({ event: input.eventType, data: input.payload });
      if (Buffer.byteLength(body, "utf8") > MAX_WEBHOOK_PAYLOAD_BYTES) {
        console.warn(
          `[Webhook Dispatcher] Skipped oversized payload (${Buffer.byteLength(body)} bytes) for webhook ${webhook.id}`
        );
        await logDelivery({
          webhookId: webhook.id,
          eventType: input.eventType,
          success: false,
          statusCode: null,
          payload: input.payload,
          responseBody: "Skipped: payload exceeded maximum allowed size",
        });
        result.failed += 1;
        continue;
      }

      // Asynchronous event-driven delivery via Temporal in production
      if (process.env.NODE_ENV !== "test" && process.env.TEMPORAL_ADDRESS) {
        try {
          await startWebhookDispatchWorkflow({
            webhookId: webhook.id,
            orgId: input.orgId,
            endpointUrl: webhook.url,
            secret: webhook.secret,
            eventType: input.eventType,
            payload: input.payload,
          });
          result.delivered += 1;
          continue;
        } catch (temporalErr) {
          console.warn(
            `[Webhook Dispatcher] Temporal dispatch error for webhook ${webhook.id}, falling back to direct:`,
            temporalErr
          );
        }
      }

      const signature = signPayload(webhook.secret, body);

      try {
        const response = await fetch(webhook.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [WEBHOOK_SIGNATURE_HEADER]: `sha256=${signature}`,
          },
          body,
          signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
          redirect: "error",
        });

        let responseBody: string | null = null;
        try {
          responseBody = await response.text();
        } catch {
          responseBody = null;
        }

        const success = response.ok; // 2xx
        if (success) {
          result.delivered += 1;
        } else {
          result.failed += 1;
        }

        await logDelivery({
          webhookId: webhook.id,
          eventType: input.eventType,
          success,
          statusCode: response.status,
          payload: input.payload,
          responseBody,
        });
      } catch (error: unknown) {
        const err = error as { name?: string; message?: string };
        const reason =
          err?.name === "TimeoutError" || err?.name === "AbortError"
            ? "Timed out after 5s"
            : err?.message || "Network error";

        result.failed += 1;
        console.error(`[Webhook Dispatcher] Delivery failed for webhook ${webhook.id}: ${reason}`);
        await logDelivery({
          webhookId: webhook.id,
          eventType: input.eventType,
          success: false,
          statusCode: null,
          payload: input.payload,
          responseBody: reason,
        });
      }
    }
  } catch (error) {
    // Fail-safe: webhook dispatch must never break the caller's flow
    console.error("[Webhook Dispatcher] Unexpected dispatch failure:", error);
  }

  return result;
}
