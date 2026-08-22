import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, webhookDeliveries, webhooks } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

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
 * DELETE /api/orgs/[orgId]/webhooks/[webhookId]
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Removes an outbound webhook permanently. Associated delivery records
 * are cascade-deleted by the database foreign key.
 *
 * Governance & Security Constraints:
 * - Tenant Isolation: Strictly includes `WHERE id = webhookId AND org_id = orgId`
 *   so maintainers cannot delete webhooks belonging to other organizations.
 */
export const DELETE = withRole("maintainer", async (_req: NextRequest, { user, orgId, params }) => {
  const webhookId = await resolveWebhookId(params);
  if (!webhookId) {
    return NextResponse.json({ error: "Invalid webhook ID format" }, { status: 400 });
  }

  try {
    // 1. Verify existence within this organization before deletion
    const [existing] = await db
      .select({ id: webhooks.id, url: webhooks.url })
      .from(webhooks)
      .where(and(eq(webhooks.id, webhookId), eq(webhooks.orgId, orgId)))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "Webhook not found in this organization" },
        { status: 404 }
      );
    }

    // 2. Delete delivery history first (explicit for clarity; FK also cascades)
    await db.delete(webhookDeliveries).where(eq(webhookDeliveries.webhookId, webhookId));

    // 3. Delete the webhook itself
    await db.delete(webhooks).where(and(eq(webhooks.id, webhookId), eq(webhooks.orgId, orgId)));

    // 4. Record audit log
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "webhook.deleted",
      targetType: "webhook",
      targetId: webhookId,
      metadata: {
        url: existing.url,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Webhook deleted successfully",
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to delete webhook",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
