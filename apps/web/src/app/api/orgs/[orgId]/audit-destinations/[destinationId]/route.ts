import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, orgs, auditDestinations } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { encrypt } from "@/lib/encryption";
import {
  maskToken,
  updateAuditDestinationSchema,
  type SafeAuditDestination,
} from "@/lib/validations/audit-destination";

export const dynamic = "force-dynamic";

async function checkEnterpriseTier(orgId: string): Promise<boolean> {
  const [org] = await db.select({ plan: orgs.plan }).from(orgs).where(eq(orgs.id, orgId)).limit(1);

  return org?.plan?.toLowerCase() === "enterprise";
}

async function extractDestinationId(params?: RouteParams): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const val = resolved?.destinationId || resolved?.destination_id;
  return typeof val === "string" ? val : Array.isArray(val) ? val[0] : null;
}

/**
 * DELETE /api/orgs/[orgId]/audit-destinations/[destinationId]
 *
 * Protected with `withRole('owner')` and Enterprise tier check.
 * Permanently removes a SIEM streaming destination and stops further event forwarding.
 */
export const DELETE = withRole("owner", async (_req: NextRequest, { user, orgId, params }) => {
  try {
    const isEnterprise = await checkEnterpriseTier(orgId);
    if (!isEnterprise) {
      return NextResponse.json(
        {
          error: "Audit Log Streaming (SIEM Integration) requires an Enterprise subscription",
          code: "ENTERPRISE_PLAN_REQUIRED",
        },
        { status: 402 }
      );
    }

    const destinationId = await extractDestinationId(params);
    if (!destinationId) {
      return NextResponse.json({ error: "Missing destinationId route parameter" }, { status: 400 });
    }

    const [existing] = await db
      .select({
        id: auditDestinations.id,
        provider: auditDestinations.provider,
        endpointUrl: auditDestinations.endpointUrl,
      })
      .from(auditDestinations)
      .where(and(eq(auditDestinations.id, destinationId), eq(auditDestinations.orgId, orgId)))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Audit destination not found" }, { status: 404 });
    }

    await db
      .delete(auditDestinations)
      .where(and(eq(auditDestinations.id, destinationId), eq(auditDestinations.orgId, orgId)));

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "audit_destination.deleted",
      targetType: "audit_destination",
      targetId: destinationId,
      metadata: {
        provider: existing.provider,
        endpointUrl: existing.endpointUrl,
      },
    });

    return NextResponse.json(
      { success: true, message: "Audit destination deleted" },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to delete audit destination",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * PATCH /api/orgs/[orgId]/audit-destinations/[destinationId]
 *
 * Protected with `withRole('owner')` and Enterprise tier check.
 * Updates configuration or toggles active status.
 */
export const PATCH = withRole("owner", async (req: NextRequest, { user, orgId, params }) => {
  try {
    const isEnterprise = await checkEnterpriseTier(orgId);
    if (!isEnterprise) {
      return NextResponse.json(
        {
          error: "Audit Log Streaming (SIEM Integration) requires an Enterprise subscription",
          code: "ENTERPRISE_PLAN_REQUIRED",
        },
        { status: 402 }
      );
    }

    const destinationId = await extractDestinationId(params);
    if (!destinationId) {
      return NextResponse.json({ error: "Missing destinationId route parameter" }, { status: 400 });
    }

    const [existing] = await db
      .select()
      .from(auditDestinations)
      .where(and(eq(auditDestinations.id, destinationId), eq(auditDestinations.orgId, orgId)))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Audit destination not found" }, { status: 404 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
    }

    const parseResult = updateAuditDestinationSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: "Validation failed",
          details: parseResult.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const updatePayload: Partial<typeof auditDestinations.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (parseResult.data.isActive !== undefined) {
      updatePayload.isActive = parseResult.data.isActive;
    } else if (parseResult.data.is_active !== undefined) {
      updatePayload.isActive = parseResult.data.is_active;
    }

    const newUrl = parseResult.data.endpointUrl || parseResult.data.endpoint_url;
    if (newUrl) {
      updatePayload.endpointUrl = newUrl;
    }

    const newToken = parseResult.data.authToken || parseResult.data.auth_token;
    if (newToken) {
      updatePayload.authToken = encrypt(newToken);
    }

    const [updated] = await db
      .update(auditDestinations)
      .set(updatePayload)
      .where(and(eq(auditDestinations.id, destinationId), eq(auditDestinations.orgId, orgId)))
      .returning();

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "audit_destination.updated",
      targetType: "audit_destination",
      targetId: destinationId,
      metadata: {
        isActive: updated.isActive,
        endpointUrl: updated.endpointUrl,
        provider: updated.provider,
      },
    });

    const safeResult: SafeAuditDestination = {
      id: updated.id,
      orgId: updated.orgId,
      provider: updated.provider,
      endpointUrl: updated.endpointUrl,
      authToken: maskToken(updated.authToken),
      isActive: updated.isActive,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };

    return NextResponse.json(safeResult, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to update audit destination",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
