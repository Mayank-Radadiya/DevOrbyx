import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db, webhooks } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import {
  createWebhookSchema,
  type SafeWebhook,
  WEBHOOK_EVENT_TYPES,
} from "@/lib/validations/webhook";

export const dynamic = "force-dynamic";

/**
 * Strips the HMAC signing secret from a webhook record before returning it to clients.
 * The secret is only ever revealed once, in the POST /webhooks creation response.
 */
function toSafeWebhook(row: {
  id: string;
  orgId: string;
  url: string;
  events: string[];
  isActive: boolean;
  createdAt: Date;
}): SafeWebhook {
  return {
    id: row.id,
    orgId: row.orgId,
    url: row.url,
    events: row.events ?? [],
    isActive: row.isActive,
    createdAt: row.createdAt,
  };
}

/**
 * GET /api/orgs/[orgId]/webhooks
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Lists all outbound webhooks configured for the organization.
 * The signing secret is never included in list responses.
 */
export const GET = withRole("maintainer", async (_req: NextRequest, { orgId }) => {
  try {
    const rows = await db
      .select({
        id: webhooks.id,
        orgId: webhooks.orgId,
        url: webhooks.url,
        secret: webhooks.secret,
        events: webhooks.events,
        isActive: webhooks.isActive,
        createdAt: webhooks.createdAt,
      })
      .from(webhooks)
      .where(eq(webhooks.orgId, orgId))
      .orderBy(asc(webhooks.createdAt));

    return NextResponse.json(rows.map(toSafeWebhook), { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve webhooks",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * POST /api/orgs/[orgId]/webhooks
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Creates a new outbound webhook for the organization.
 *
 * Security:
 * - Generates a cryptographically secure HMAC signing secret (48 hex chars) that
 *   is returned exactly once in this response and never again.
 * - Validates the target URL against SSRF rules (no localhost / private ranges).
 */
export const POST = withRole("maintainer", async (req: NextRequest, { user, orgId }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = createWebhookSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { url, events, is_active, isActive } = parseResult.data;
  const targetIsActive = is_active ?? isActive ?? true;

  try {
    // Generate a secure 256-bit (32-byte / 64 hex characters) one-time HMAC signing secret
    const secret = randomBytes(32).toString("hex");

    const [newWebhook] = await db
      .insert(webhooks)
      .values({
        orgId,
        url,
        secret,
        events: [...events],
        isActive: targetIsActive,
      })
      .returning();

    // Record audit log
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "webhook.created",
      targetType: "webhook",
      targetId: newWebhook.id,
      metadata: {
        url: newWebhook.url,
        events: newWebhook.events,
        isActive: newWebhook.isActive,
      },
    });

    // The only response that ever contains the signing secret
    return NextResponse.json(
      {
        ...toSafeWebhook(newWebhook),
        endpoint_url: newWebhook.url,
        secret,
        supportedEvents: WEBHOOK_EVENT_TYPES,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to create webhook",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
