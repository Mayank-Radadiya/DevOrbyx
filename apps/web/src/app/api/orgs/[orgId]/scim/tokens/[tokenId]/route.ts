import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { revokeScimToken } from "@/lib/scim";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/orgs/[orgId]/scim/tokens/[tokenId]
 *
 * Revokes an existing SCIM token for the organization.
 * Strictly protected by `withRole('owner')`.
 */
export const DELETE = withRole("owner", async (_req: NextRequest, { orgId, params }) => {
  try {
    const resolvedParams = await Promise.resolve(params);
    const tokenId = resolvedParams?.tokenId as string | undefined;

    const [org] = await db
      .select({ id: orgs.id, plan: orgs.plan })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    const success = await revokeScimToken(orgId, tokenId);

    return NextResponse.json({
      success,
      message: success ? "SCIM token revoked successfully" : "No token found to revoke",
    });
  } catch {
    return NextResponse.json({ error: "Failed to revoke SCIM token" }, { status: 500 });
  }
});
