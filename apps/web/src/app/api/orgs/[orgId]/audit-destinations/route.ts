import { NextResponse, type NextRequest } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db, orgs, auditDestinations } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { encrypt } from "@/lib/encryption";
import {
  createAuditDestinationSchema,
  maskToken,
  type AuditDestinationProvider,
  type SafeAuditDestination,
} from "@/lib/validations/audit-destination";

export const dynamic = "force-dynamic";

function toSafeDestination(row: {
  id: string;
  orgId: string;
  provider: AuditDestinationProvider;
  endpointUrl: string;
  authToken: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}): SafeAuditDestination {
  return {
    id: row.id,
    orgId: row.orgId,
    provider: row.provider,
    endpointUrl: row.endpointUrl,
    authToken: maskToken(row.authToken),
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Checks if the organization is subscribed to the Enterprise plan tier.
 */
async function checkEnterpriseTier(orgId: string): Promise<boolean> {
  const [org] = await db.select({ plan: orgs.plan }).from(orgs).where(eq(orgs.id, orgId)).limit(1);

  return org?.plan?.toLowerCase() === "enterprise";
}

/**
 * GET /api/orgs/[orgId]/audit-destinations
 *
 * Protected with `withRole('owner')` and Enterprise tier check.
 * Lists all configured SIEM streaming destinations with masked tokens.
 */
export const GET = withRole("owner", async (_req: NextRequest, { orgId }) => {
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

    const rows = await db
      .select({
        id: auditDestinations.id,
        orgId: auditDestinations.orgId,
        provider: auditDestinations.provider,
        endpointUrl: auditDestinations.endpointUrl,
        authToken: auditDestinations.authToken,
        isActive: auditDestinations.isActive,
        createdAt: auditDestinations.createdAt,
        updatedAt: auditDestinations.updatedAt,
      })
      .from(auditDestinations)
      .where(eq(auditDestinations.orgId, orgId))
      .orderBy(asc(auditDestinations.createdAt));

    return NextResponse.json(rows.map(toSafeDestination), { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve audit destinations",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * POST /api/orgs/[orgId]/audit-destinations
 *
 * Protected with `withRole('owner')` and Enterprise tier check.
 * Creates a new SIEM audit log streaming destination.
 * Encrypts the raw authentication token / API key at rest using AES-256-GCM.
 */
export const POST = withRole("owner", async (req: NextRequest, { user, orgId }) => {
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

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
    }

    const parseResult = createAuditDestinationSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: "Validation failed",
          details: parseResult.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { provider } = parseResult.data;
    const endpointUrl = (parseResult.data.endpointUrl || parseResult.data.endpoint_url)!;
    const rawAuthToken = (parseResult.data.authToken || parseResult.data.auth_token)!;
    const isActive =
      parseResult.data.isActive !== undefined
        ? parseResult.data.isActive
        : parseResult.data.is_active !== undefined
          ? parseResult.data.is_active
          : true;

    // Encrypt the sensitive SIEM API token / header token before writing to the database
    const encryptedToken = encrypt(rawAuthToken);

    const [inserted] = await db
      .insert(auditDestinations)
      .values({
        orgId,
        provider,
        endpointUrl,
        authToken: encryptedToken,
        isActive,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning({
        id: auditDestinations.id,
        orgId: auditDestinations.orgId,
        provider: auditDestinations.provider,
        endpointUrl: auditDestinations.endpointUrl,
        authToken: auditDestinations.authToken,
        isActive: auditDestinations.isActive,
        createdAt: auditDestinations.createdAt,
        updatedAt: auditDestinations.updatedAt,
      });

    // Record audit trail event
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "audit_destination.created",
      targetType: "audit_destination",
      targetId: inserted.id,
      metadata: {
        provider,
        endpointUrl,
        isActive,
      },
    });

    return NextResponse.json(toSafeDestination(inserted), { status: 201 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to create audit destination",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
