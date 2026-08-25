import { NextResponse, type NextRequest } from "next/server";
import { withRole } from "@/lib/api-middlewares";
import { revokeOrgApiKey } from "@/lib/api-auth";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/orgs/[orgId]/settings/api-keys/[keyId]
 * Revokes (deletes) an Organization API Key. Enforces tenant isolation.
 */
export const DELETE = withRole("maintainer", async (_req: NextRequest, { orgId, user, params }) => {
  const keyId = typeof params?.keyId === "string" ? params.keyId : undefined;
  if (!keyId) {
    return NextResponse.json({ error: "API key ID is required" }, { status: 400 });
  }

  try {
    const revoked = await revokeOrgApiKey(orgId, keyId);
    if (!revoked) {
      return NextResponse.json({ error: "API key not found" }, { status: 404 });
    }

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "api_key.revoked",
      targetType: "api_key",
      targetId: keyId,
    });

    return NextResponse.json({ success: true }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to revoke API key" }, { status: 500 });
  }
});
