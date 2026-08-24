import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { createScimToken, getScimBaseUrl, getScimTokenForOrg } from "@/lib/scim";

export const dynamic = "force-dynamic";

/**
 * GET /api/orgs/[orgId]/scim/tokens
 *
 * Retrieves metadata for the active SCIM 2.0 Bearer token and Base URL.
 * Strictly protected by `withRole('owner')` and Enterprise tier check.
 */
export const GET = withRole("owner", async (req: NextRequest, { orgId }) => {
  try {
    const [org] = await db
      .select({ id: orgs.id, plan: orgs.plan })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    if (org.plan !== "enterprise") {
      return NextResponse.json(
        { error: "SCIM 2.0 Directory Sync is an Enterprise-only feature." },
        { status: 403 }
      );
    }

    const token = await getScimTokenForOrg(orgId);
    const baseUrl = `${getScimBaseUrl(req)}/api/scim/v2/${orgId}`;

    return NextResponse.json({
      token,
      baseUrl,
      isEnterprise: true,
    });
  } catch {
    return NextResponse.json({ error: "Failed to retrieve SCIM configuration" }, { status: 500 });
  }
});

/**
 * POST /api/orgs/[orgId]/scim/tokens
 *
 * Generates a new SCIM API Bearer token for the organization.
 * The raw token secret is returned once and NEVER stored in the database.
 * Strictly protected by `withRole('owner')` and Enterprise tier check.
 */
export const POST = withRole("owner", async (req: NextRequest, { orgId }) => {
  try {
    const [org] = await db
      .select({ id: orgs.id, plan: orgs.plan })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    if (org.plan !== "enterprise") {
      return NextResponse.json(
        { error: "SCIM 2.0 Directory Sync is an Enterprise-only feature." },
        { status: 403 }
      );
    }

    const result = await createScimToken(orgId);
    const baseUrl = `${getScimBaseUrl(req)}/api/scim/v2/${orgId}`;

    return NextResponse.json(
      {
        id: result.id,
        orgId: result.orgId,
        token: result.token,
        prefix: result.prefix,
        createdAt: result.createdAt,
        baseUrl,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ error: "Failed to generate SCIM token" }, { status: 500 });
  }
});
