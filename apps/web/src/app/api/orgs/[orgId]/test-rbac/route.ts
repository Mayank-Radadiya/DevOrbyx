import { NextResponse } from "next/server";
import { withRole } from "@/lib/api-middlewares";

export const dynamic = "force-dynamic";

/**
 * Protected test route for verifying RBAC enforcement on organization resources.
 *
 * GET /api/orgs/[orgId]/test-rbac
 * - Wrapped with `withRole('maintainer', ...)`
 * - 200 OK: { "status": "authorized", "userId": "<user.id>", "orgId": "<orgId>", "role": "<userRole>" }
 * - 401 Unauthorized: When unauthenticated
 * - 403 Forbidden: When user is not a member, has insufficient role (contributor/viewer), or invalid orgId
 */
export const GET = withRole("maintainer", async (request, { user, orgId, userRole }) => {
  return NextResponse.json({
    status: "authorized",
    userId: user.id,
    orgId,
    role: userRole,
  });
});
