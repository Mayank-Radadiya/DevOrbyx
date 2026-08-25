import { NextResponse, type NextRequest } from "next/server";
import { withRole } from "@/lib/api-middlewares";
import { createOrgApiKey, listOrgApiKeys } from "@/lib/api-auth";
import { logAuditAction } from "@/lib/audit-logger";
import { createOrgApiKeySchema } from "@/lib/validations/api-key";

export const dynamic = "force-dynamic";

/**
 * GET /api/orgs/[orgId]/settings/api-keys
 * Lists all Organization API Keys. Returns metadata and safe prefix,
 * never the raw key or its hash.
 */
export const GET = withRole("maintainer", async (_req: NextRequest, { orgId }) => {
  try {
    const keys = await listOrgApiKeys(orgId);
    return NextResponse.json(keys, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to retrieve API keys" }, { status: 500 });
  }
});

/**
 * POST /api/orgs/[orgId]/settings/api-keys
 * Generates a new Organization API Key.
 * The raw key is returned only once in this response and is NEVER stored in the database.
 */
export const POST = withRole("maintainer", async (req: NextRequest, { orgId, user }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = createOrgApiKeySchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { name, expires_in_days, scopes } = parseResult.data;

  try {
    const result = await createOrgApiKey({
      orgId,
      name,
      scopes,
      createdBy: user.id,
      expiresInDays: expires_in_days ?? null,
    });

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "api_key.created",
      targetType: "api_key",
      targetId: result.id,
      metadata: { name: result.name, scopes: result.scopes, prefix: result.prefix },
    });

    return NextResponse.json(result, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Failed to generate API key" }, { status: 500 });
  }
});
