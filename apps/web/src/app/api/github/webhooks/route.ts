import { NextResponse, type NextRequest } from "next/server";
import { after } from "next/server";
import { getGitHubWebhookSecret, verifyGitHubWebhookSignature } from "@/lib/github";
import { processWebhookAsync } from "@/lib/webhook-router";
import {
  checkMultiRateLimit,
  createRateLimitResponse,
  extractClientIp,
  type MultiTierTarget,
  ACTOR_RATE_LIMITS,
} from "@/lib/rate-limit";
import {
  isWebhookDeliveryProcessed,
  tryAcquireWebhookDelivery,
  recordWebhookDelivery,
  deriveWebhookDeliveryId,
} from "@/lib/webhook-dedup";

export const dynamic = "force-dynamic";

/**
 * POST /api/github/webhooks
 *
 * Centralized GitHub App webhook receiver route.
 *
 * Requirements & Security:
 * 1. Fast Acknowledgement: Returns 200 OK immediately to satisfy GitHub's 10-second webhook timeout requirement.
 * 2. Deduplication (Task 154): Silently skips re-deliveries based on `x-github-delivery` (or deterministic body hash) via Redis caching.
 * 3. Signature Verification: Validates HMAC-SHA256 signature against GITHUB_APP_WEBHOOK_SECRET using constant-time comparison.
 * 4. Raw Body Processing: Reads `req.text()` directly before JSON parsing to guarantee signature accuracy.
 * 5. Rate Limiting (Task 150): Keys off origin IP and payload installation ID to prevent DDoS and noisy repo starvation.
 * 6. Asynchronous Enqueueing: Delegates payload processing to `processWebhookAsync` via Next.js `after()` background execution.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const signature = req.headers.get("x-hub-signature-256");
  const event = req.headers.get("x-github-event") || "unknown";
  const rawDeliveryHeader = req.headers.get("x-github-delivery");

  // Fast Deduplication Check (Task 154):
  // If x-github-delivery header is present, check Redis before body parsing or processing
  if (rawDeliveryHeader && rawDeliveryHeader.trim() && rawDeliveryHeader.trim() !== "none") {
    const isDuplicate = await isWebhookDeliveryProcessed(rawDeliveryHeader.trim());
    if (isDuplicate) {
      console.log(
        `[GitHub Webhook Skipped] duplicate delivery=${rawDeliveryHeader.trim()} event=${event}`
      );
      return NextResponse.json(
        {
          received: true,
          event,
          status: "duplicate",
          deliveryId: rawDeliveryHeader.trim(),
        },
        { status: 200 }
      );
    }
  }

  // 1. Signature header check
  if (!signature) {
    console.warn(
      `[GitHub Webhook Rejected] event=${event} reason=missing_signature delivery=${rawDeliveryHeader || "none"}`
    );
    return NextResponse.json(
      { error: "Unauthorized: Missing x-hub-signature-256 header" },
      { status: 401 }
    );
  }

  // 2. Read raw request body as string
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    console.warn(
      `[GitHub Webhook Rejected] event=${event} reason=body_read_failure delivery=${rawDeliveryHeader || "none"}`
    );
    return NextResponse.json(
      { error: "Bad Request: Failed to read request body" },
      { status: 400 }
    );
  }

  // Fallback Deduplication Check (Task 154):
  // When x-github-delivery header is missing, derive key from SHA-256 hash of payload body
  const deliveryId = deriveWebhookDeliveryId(rawDeliveryHeader, rawBody);
  if (!rawDeliveryHeader || rawDeliveryHeader.trim() === "none" || !rawDeliveryHeader.trim()) {
    const isDuplicate = await isWebhookDeliveryProcessed(deliveryId);
    if (isDuplicate) {
      console.log(
        `[GitHub Webhook Skipped] duplicate fallback delivery=${deliveryId} event=${event}`
      );
      return NextResponse.json(
        {
          received: true,
          event,
          status: "duplicate",
          deliveryId,
        },
        { status: 200 }
      );
    }
  }

  console.log(`[GitHub Webhook Inbound] event=${event} delivery=${deliveryId}`);

  // 3. Retrieve webhook secret and verify HMAC-SHA256 signature
  let webhookSecret: string;
  try {
    webhookSecret = getGitHubWebhookSecret();
  } catch {
    console.warn(
      `[GitHub Webhook Rejected] event=${event} reason=missing_webhook_secret delivery=${deliveryId}`
    );
    return NextResponse.json(
      { error: "Unauthorized: Webhook secret not configured" },
      { status: 401 }
    );
  }

  const isValidSignature = verifyGitHubWebhookSignature(rawBody, signature, webhookSecret);
  if (!isValidSignature) {
    console.warn(
      `[GitHub Webhook Rejected] event=${event} reason=invalid_signature delivery=${deliveryId}`
    );
    return NextResponse.json(
      { error: "Unauthorized: Invalid webhook cryptographic signature" },
      { status: 401 }
    );
  }

  console.log(`[GitHub Webhook Accepted] event=${event} delivery=${deliveryId}`);

  // 4. Safely parse JSON payload post-verification
  let payload: Record<string, unknown> = {};
  if (rawBody.trim().length > 0) {
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Bad Request: Invalid JSON payload in webhook body" },
        { status: 400 }
      );
    }
  }

  // 4.5. Rate Limiting Check (Task 150):
  // Prevent DDoS and noisy repository starvation:
  // Keys off the origin IP address or the installation ID parsed from the payload.
  const clientIp = extractClientIp(req);
  const rawInstallationId =
    payload && typeof payload === "object" && "installation" in payload && payload.installation
      ? (payload.installation as { id?: string | number }).id
      : null;
  const installationId = rawInstallationId ? String(rawInstallationId) : null;

  const webhookTargets: MultiTierTarget[] = [];
  if (installationId) {
    webhookTargets.push({
      key: `installation:${installationId}`,
      tier: ACTOR_RATE_LIMITS.user.webhook || { capacity: 60, refillRate: 1, windowSeconds: 60 },
      type: "installation",
    });
  }
  webhookTargets.push({
    key: `ip:${clientIp}`,
    tier: ACTOR_RATE_LIMITS.global.webhook || { capacity: 150, refillRate: 2.5, windowSeconds: 60 },
    type: "ip",
  });

  const rlResult = await checkMultiRateLimit(webhookTargets);
  if (!rlResult.allowed) {
    console.warn(
      `[GitHub Webhook Rate Limited] event=${event} delivery=${deliveryId} installation=${installationId ?? "none"} ip=${clientIp} retryAfter=${rlResult.retryAfter}`
    );
    return createRateLimitResponse(
      rlResult,
      installationId
        ? `Rate limit exceeded for GitHub App installation ${installationId}.`
        : "Rate limit exceeded for inbound webhooks."
    );
  }

  // 4.8. Atomic Concurrency Lock (Task 154):
  // Atomically claim delivery ID in Redis to avoid simultaneous delivery race conditions
  const acquired = await tryAcquireWebhookDelivery(deliveryId);
  if (!acquired) {
    console.log(
      `[GitHub Webhook Skipped] concurrent duplicate delivery=${deliveryId} event=${event}`
    );
    return NextResponse.json(
      {
        received: true,
        event,
        status: "duplicate",
        deliveryId,
      },
      { status: 200 }
    );
  }

  // 5. Enqueue asynchronous background processing
  // Uses Next.js after() to run asynchronously after response dispatch
  if (typeof after === "function") {
    try {
      after(async () => {
        await processWebhookAsync(event, payload, deliveryId);
      });
    } catch {
      // Fallback fire-and-forget execution
      void processWebhookAsync(event, payload, deliveryId).catch((err) => {
        console.error("Async webhook execution error:", err);
      });
    }
  } else {
    void processWebhookAsync(event, payload, deliveryId).catch((err) => {
      console.error("Async webhook execution error:", err);
    });
  }

  // Ensure TTL and persistence are recorded
  await recordWebhookDelivery(deliveryId);

  // 6. Fast Acknowledgement (200 OK)
  return NextResponse.json(
    {
      received: true,
      event,
      status: "enqueued",
    },
    { status: 200 }
  );
}
