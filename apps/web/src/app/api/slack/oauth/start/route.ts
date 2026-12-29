import { NextResponse, type NextRequest } from "next/server";
import { requireUser, UnauthorizedError, createUnauthorizedResponse } from "@/lib/auth-utils";
import { checkPermission, isValidUuid } from "@/lib/rbac";
import { createForbiddenResponse } from "@/lib/api-middlewares";
import { signSlackState } from "@/lib/slack/state";
import { buildSlackAuthorizeUrl } from "@/lib/slack/client";

export const dynamic = "force-dynamic";

/**
 * GET /api/slack/oauth/start?orgId=<uuid>
 *
 * Owner-only entry point for the Slack installation flow. Signs a short-lived
 * state token bound to (orgId, userId) and redirects to Slack's consent screen.
 *
 * Note: uses manual requireUser + checkPermission instead of withRole('owner')
 * because withRole resolves orgId from route params, while this route carries
 * the org in the query string. Enforcement is equivalent: 401 unauthenticated,
 * 403 non-owner or missing/invalid org context.
 */
export async function GET(req: NextRequest): Promise<Response> {
  let userId: string;
  try {
    const session = await requireUser(req);
    userId = session.user.id;
  } catch (error) {
    const message =
      error instanceof UnauthorizedError ? error.message : "Unauthorized: Authentication required";
    return createUnauthorizedResponse(message);
  }

  const orgId = new URL(req.url).searchParams.get("orgId");
  if (!orgId || !isValidUuid(orgId)) {
    return createForbiddenResponse("Forbidden: Missing or invalid organization context");
  }

  let allowed = false;
  try {
    allowed = await checkPermission(userId, orgId, "owner");
  } catch {
    return createForbiddenResponse("Forbidden: Authorization evaluation failed");
  }
  if (!allowed) {
    return createForbiddenResponse("Forbidden: Insufficient permissions");
  }

  if (!process.env.SLACK_CLIENT_ID) {
    return NextResponse.json({ error: "Slack integration is not configured" }, { status: 500 });
  }

  try {
    const state = await signSlackState({ orgId, userId });
    return NextResponse.redirect(buildSlackAuthorizeUrl(state));
  } catch (error) {
    console.error("[slack oauth start] authorization setup failed", error);
    return NextResponse.json({ error: "Slack integration is not configured" }, { status: 500 });
  }
}
