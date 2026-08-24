import { z } from "zod";

/**
 * Canonical outbound webhook event types that DevOrbit can dispatch.
 * Consumers subscribe to a subset of these (or '*') when registering a webhook.
 */
export const WEBHOOK_EVENT_TYPES = [
  "guardrail.violated",
  "guardrail.violation",
  "guardrail.failed",
  "remediation.completed",
  "remediation.complete",
  "pr.reviewed",
  "pr_review.completed",
  "*",
] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export const WebhookEventTypeSchema = z.string().min(1);

/**
 * Standard event types presented for selection in the settings UI.
 */
export const DISPLAY_WEBHOOK_EVENT_TYPES = [
  "guardrail.violated",
  "remediation.completed",
  "pr.reviewed",
  "*",
] as const;

/**
 * Maximum allowed serialized payload size for outbound webhook deliveries (1MB).
 * Only lightweight metadata and summaries are dispatched — never raw git diffs.
 */
export const MAX_WEBHOOK_PAYLOAD_BYTES = 1024 * 1024;

/**
 * Hostnames and IP patterns that must never receive outbound webhooks.
 * Guards against Server-Side Request Forgery (SSRF) against localhost,
 * RFC1918 private ranges, link-local addresses (including the AWS/VPC
 * metadata endpoint 169.254.169.254), and loopback / unique-local IPv6.
 */
const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
]);

const BLOCKED_IPV4_PATTERNS: RegExp[] = [
  /^127\./, // loopback
  /^10\./, // RFC1918 private
  /^0\./, // "this network"
  /^169\.254\./, // link-local (cloud metadata endpoints)
  /^192\.0\.0\./, // IETF protocol assignments
  /^192\.168\./, // RFC1918 private
  /^172\.(1[6-9]|2\d|3[01])\./, // RFC1918 private
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, // CGNAT 100.64.0.0/10
];

/**
 * Validates whether a webhook URL is safe to dispatch to.
 *
 * Rules:
 * - Must parse as an absolute http(s) URL.
 * - Hostname must not be a blocked internal hostname or resolve textually into
 *   a private / loopback / link-local IP range (SSRF protection).
 *
 * This is a static textual check; DNS-level pinning is out of scope for this iteration.
 */
export function isAllowedWebhookUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return false;
  }

  let hostname = parsed.hostname.toLowerCase().trim();
  // Strip IPv6 literal brackets: [::1] -> ::1
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    hostname = hostname.slice(1, -1);
  }

  if (!hostname || BLOCKED_HOSTNAMES.has(hostname)) {
    return false;
  }
  if (
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    return false;
  }

  // IPv6 loopback, unique-local (fc00::/7), and link-local (fe80::/10)
  if (hostname.includes(":")) {
    const compact = hostname.toLowerCase();
    if (
      compact === "::1" ||
      compact === "::" ||
      compact.startsWith("fc") ||
      compact.startsWith("fd") ||
      compact.startsWith("fe8") ||
      compact.startsWith("fe9") ||
      compact.startsWith("fea") ||
      compact.startsWith("feb")
    ) {
      return false;
    }
    return true;
  }

  return !BLOCKED_IPV4_PATTERNS.some((pattern) => pattern.test(hostname));
}

/**
 * Zod validation schema for creating a new outbound webhook.
 */
export const createWebhookSchema = z
  .object({
    url: z.string().trim().optional(),
    endpoint_url: z.string().trim().optional(),
    endpointUrl: z.string().trim().optional(),
    events: z.array(z.string()).min(1, "Subscribe to at least one event type"),
    is_active: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    const rawUrl = data.url || data.endpoint_url || data.endpointUrl;
    if (!rawUrl || rawUrl.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Webhook URL is required",
        path: ["url"],
      });
      return;
    }
    if (rawUrl.length > 2048) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "URL must be 2048 characters or fewer",
        path: ["url"],
      });
      return;
    }
    if (!isAllowedWebhookUrl(rawUrl)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "URL must be a public http(s) endpoint — localhost, private, and link-local addresses are not allowed",
        path: ["url"],
      });
    }
  })
  .transform((data) => {
    const rawUrl = (data.url || data.endpoint_url || data.endpointUrl)!;
    const active = data.is_active ?? data.isActive ?? true;
    return {
      url: rawUrl,
      endpoint_url: rawUrl,
      events: data.events,
      isActive: active,
      is_active: active,
    };
  });

export type CreateWebhookInput = z.infer<typeof createWebhookSchema>;

/** Shape returned by list/get webhook endpoints (secret never included). */
export interface SafeWebhook {
  id: string;
  orgId: string;
  url: string;
  events: string[];
  isActive: boolean;
  createdAt: Date;
}

/**
 * One outbound delivery attempt for a webhook, as returned by the
 * delivery-logs endpoint. `createdAt` is an ISO string so the shape is
 * safely serializable across the server/client boundary.
 */
export interface WebhookDeliveryEntry {
  id: string;
  webhookId: string;
  eventType: string;
  statusCode: number | null;
  success: boolean;
  payload: unknown;
  responseBody: string | null;
  createdAt: string;
}

/** SafeWebhook with `createdAt` serialized to an ISO string for client props. */
export type SerializedSafeWebhook = Omit<SafeWebhook, "createdAt"> & { createdAt: string };
