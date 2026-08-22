import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@/lib/auth";
import { revokePersonalAccessToken } from "@/lib/pat";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

async function resolveTokenId(
  params?:
    | Promise<Record<string, string | string[] | undefined>>
    | Record<string, string | string[] | undefined>
): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.tokenId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * DELETE /api/user/tokens/[tokenId]
 * Revokes a Personal Access Token for the authenticated user.
 * Strictly scoped to the authenticated user's ID for tenant/user isolation.
 */
export const DELETE = withAuth(async (_req: NextRequest, { user, params }) => {
  const tokenId = await resolveTokenId(params);
  if (!tokenId) {
    return NextResponse.json({ error: "Invalid token ID format" }, { status: 400 });
  }

  try {
    const revoked = await revokePersonalAccessToken(user.id, tokenId);
    if (!revoked) {
      return NextResponse.json({ error: "Token not found" }, { status: 404 });
    }

    return NextResponse.json(
      { success: true, message: "Token revoked successfully", id: tokenId },
      { status: 200 }
    );
  } catch {
    return NextResponse.json({ error: "Failed to revoke personal access token" }, { status: 500 });
  }
});
