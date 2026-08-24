import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { deleteConnection, updateConnection, updateConnectionSchema } from "@/lib/sso/connections";

export const dynamic = "force-dynamic";

function extractConnectionId(
  params?: Record<string, string | string[] | undefined>
): string | null {
  const value = Array.isArray(params?.connectionId) ? params.connectionId[0] : params?.connectionId;
  return value ?? null;
}

async function requireEnterpriseOrg(orgId: string) {
  const [org] = await db
    .select({ id: orgs.id, plan: orgs.plan })
    .from(orgs)
    .where(eq(orgs.id, orgId))
    .limit(1);

  if (!org) {
    return { error: NextResponse.json({ error: "Organization not found" }, { status: 404 }) };
  }

  if (org.plan !== "enterprise") {
    return {
      error: NextResponse.json({ error: "SSO is an Enterprise-only feature." }, { status: 403 }),
    };
  }

  return { org };
}

/**
 * PATCH /api/orgs/[orgId]/settings/sso/[connectionId]
 *
 * Updates connection lifecycle fields (enforce SSO for the domain,
 * activate/deactivate). Does not rotate IdP metadata.
 */
export const PATCH = withRole("owner", async (req: NextRequest, ctx) => {
  try {
    const gate = await requireEnterpriseOrg(ctx.orgId);
    if (gate.error) {
      return gate.error;
    }

    const connectionId = extractConnectionId(ctx.params);

    if (!connectionId) {
      return NextResponse.json({ error: "Missing connection id" }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = updateConnectionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const updated = await updateConnection(ctx.orgId, connectionId, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "SSO connection not found" }, { status: 404 });
    }

    return NextResponse.json(updated);
  } catch {
    return NextResponse.json({ error: "Failed to update SSO connection" }, { status: 500 });
  }
});

/**
 * DELETE /api/orgs/[orgId]/settings/sso/[connectionId]
 *
 * Removes the SSO connection both from Jackson's transient stores and from
 * `sso_connections`. Domain enforcement is lifted automatically.
 */
export const DELETE = withRole("owner", async (_req: NextRequest, ctx) => {
  try {
    const gate = await requireEnterpriseOrg(ctx.orgId);
    if (gate.error) {
      return gate.error;
    }

    const connectionId = extractConnectionId(ctx.params);

    if (!connectionId) {
      return NextResponse.json({ error: "Missing connection id" }, { status: 400 });
    }

    const deleted = await deleteConnection(ctx.orgId, connectionId);
    if (!deleted) {
      return NextResponse.json({ error: "SSO connection not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Failed to delete SSO connection" }, { status: 500 });
  }
});
