import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { dispatchWebhookEvent } from "@/lib/webhooks/dispatch";

export const dynamic = "force-dynamic";

const internalDispatchSchema = z.object({
  orgId: z.string().uuid("orgId must be a valid UUID"),
  eventType: z.string().min(1).max(128),
  payload: z.record(z.string(), z.unknown()),
});

/**
 * POST /api/internal/webhooks/dispatch
 *
 * Trusted-background-worker entrypoint (X-Internal-Secret gated) that fans an
 * event out to every subscribed organization webhook via the Task 127 pipeline.
 * Used by the Python Temporal secret scanner to emit `secret.leaked` (Task 130).
 */
export async function POST(req: NextRequest) {
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid X-Internal-Secret header" },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = internalDispatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const result = await dispatchWebhookEvent(parsed.data);
  return NextResponse.json({ success: true, ...result }, { status: 200 });
}
