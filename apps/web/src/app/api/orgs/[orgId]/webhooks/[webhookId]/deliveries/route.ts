import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db, webhookDeliveries, webhooks } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import type { WebhookDeliveryEntry } from "@/lib/validations/webhook";

export const dynamic = "force-dynamic";

/** Cap on delivery-log rows returned per request (newest first). */
const MAX_DELIVERY_LOGS = 50;

/**
 * Safely resolves target webhookId from route parameter context.
 */
async function resolveWebhookId(params?: RouteParams): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.webhookId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * GET /api/orgs/[orgId]/webhooks/[webhookId]/deliveries
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Returns recent outbound delivery attempts for one webhook (newest first),
 * including raw payloads and response bodies for developer debugging.
 *
 * Governance & Security Constraints:
 * - Tenant Isolation: verifies `webhooks.id = webhookId AND org_id = orgId`
 *   before reading deliveries so maintainers cannot inspect other
 *   organizations' endpoints.
 */
export const GET = withRole("maintainer", async (_req: NextRequest, { orgId, params }) => {
  const webhookId = await resolveWebhookId(params);
  if (!webhookId) {
    return NextResponse.json({ error: "Invalid webhook ID format" }, { status: 400 });
  }

  try {
    // 1. Verify existence within this organization before reading logs
    const [existing] = await db
      .select({ id: webhooks.id })
      .from(webhooks)
      .where(and(eq(webhooks.id, webhookId), eq(webhooks.orgId, orgId)))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "Webhook not found in this organization" },
        { status: 404 }
      );
    }

    // 2. Recent delivery attempts, newest first
    const rows = await db
      .select({
        id: webhookDeliveries.id,
        webhookId: webhookDeliveries.webhookId,
        eventType: webhookDeliveries.eventType,
        statusCode: webhookDeliveries.statusCode,
        success: webhookDeliveries.success,
        payload: webhookDeliveries.payload,
        responseBody: webhookDeliveries.responseBody,
        createdAt: webhookDeliveries.createdAt,
      })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.webhookId, webhookId))
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(MAX_DELIVERY_LOGS);

    const deliveries: WebhookDeliveryEntry[] = rows.map((row) => ({
      id: row.id,
      webhookId: row.webhookId,
      eventType: row.eventType,
      statusCode: row.statusCode,
      success: row.success,
      payload: row.payload ?? null,
      responseBody: row.responseBody ?? null,
      createdAt: new Date(row.createdAt).toISOString(),
    }));

    return NextResponse.json({ deliveries }, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve webhook deliveries",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
