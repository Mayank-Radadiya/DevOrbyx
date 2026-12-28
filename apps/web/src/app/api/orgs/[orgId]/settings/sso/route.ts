import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import {
  createConnection,
  createConnectionSchema,
  getSpConfig,
  isSsoDomainApprovedForOrg,
  listConnections,
} from "@/lib/sso/connections";

export const dynamic = "force-dynamic";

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
 * GET /api/orgs/[orgId]/settings/sso
 *
 * Lists the organization's SSO connections plus the platform SP values
 * (ACS URL / Entity ID) needed to configure an upstream IdP.
 * Strictly protected by `withRole('owner')` and Enterprise tier check.
 */
export const GET = withRole("owner", async (_req: NextRequest, { orgId }) => {
  try {
    const gate = await requireEnterpriseOrg(orgId);
    if (gate.error) {
      return gate.error;
    }

    const [connections, spConfig] = await Promise.all([listConnections(orgId), getSpConfig()]);

    return NextResponse.json({
      connections,
      spConfig,
      isEnterprise: true,
    });
  } catch {
    return NextResponse.json({ error: "Failed to retrieve SSO configuration" }, { status: 500 });
  }
});

/**
 * POST /api/orgs/[orgId]/settings/sso
 *
 * Creates a SAML or OIDC connection for the organization. The IdP metadata
 * is validated by Jackson; secrets are stored encrypted.
 * Strictly protected by `withRole('owner')` and Enterprise tier check.
 */
export const POST = withRole("owner", async (req: NextRequest, { orgId }) => {
  try {
    const gate = await requireEnterpriseOrg(orgId);
    if (gate.error) {
      return gate.error;
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = createConnectionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    if (!isSsoDomainApprovedForOrg(parsed.data.tenant, orgId)) {
      return NextResponse.json(
        {
          error: "This email domain must be verified for your organization before configuring SSO.",
        },
        { status: 403 }
      );
    }

    const connection = await createConnection(orgId, parsed.data);
    return NextResponse.json(connection, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.includes("already exists")) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: "Failed to create SSO connection. Verify your IdP metadata." },
      { status: 400 }
    );
  }
});
