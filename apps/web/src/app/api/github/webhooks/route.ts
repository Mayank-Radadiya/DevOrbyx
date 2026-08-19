import { NextResponse, type NextRequest } from "next/server";
import { after } from "next/server";
import { getGitHubWebhookSecret, verifyGitHubWebhookSignature } from "@/lib/github";
import { processWebhookAsync } from "@/lib/webhook-router";

export const dynamic = "force-dynamic";

/**
 * POST /api/github/webhooks
 *
 * Centralized GitHub App webhook receiver route.
 *
 * Requirements & Security:
 * 1. Fast Acknowledgement: Returns 200 OK immediately to satisfy GitHub's 10-second webhook timeout requirement.
 * 2. Signature Verification: Validates HMAC-SHA256 signature against GITHUB_APP_WEBHOOK_SECRET using constant-time comparison.
 * 3. Raw Body Processing: Reads `req.text()` directly before JSON parsing to guarantee signature accuracy.
 * 4. Asynchronous Enqueueing: Delegates payload processing to `processWebhookAsync` via Next.js `after()` background execution.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const signature = req.headers.get("x-hub-signature-256");
  const event = req.headers.get("x-github-event") || "unknown";
  const deliveryId = req.headers.get("x-github-delivery") || "none";

  console.log(`[GitHub Webhook Inbound] event=${event} delivery=${deliveryId}`);

  // 1. Signature header check
  if (!signature) {
    console.warn(
      `[GitHub Webhook Rejected] event=${event} reason=missing_signature delivery=${deliveryId}`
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
      `[GitHub Webhook Rejected] event=${event} reason=body_read_failure delivery=${deliveryId}`
    );
    return NextResponse.json(
      { error: "Bad Request: Failed to read request body" },
      { status: 400 }
    );
  }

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
