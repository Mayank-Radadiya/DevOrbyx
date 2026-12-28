import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, repos } from "@/db";
import { requireUser, createUnauthorizedResponse } from "@/lib/auth-utils";
import { createForbiddenResponse, type RouteParams } from "@/lib/api-middlewares";
import { enforceOrgIpAllowlist } from "@/lib/ip-allowlist";
import { getUserOrgRole, hasRequiredRole, isValidUuid } from "@/lib/rbac";
import { POST as chatPost } from "@/app/api/orgs/[orgId]/repos/[repoId]/chat/route";

export const dynamic = "force-dynamic";

/**
 * POST /api/repos/[repoId]/ask
 *
 * Spec-path route alias for the Ask Project Brain chat interface (Task 61 / D6).
 * Resolves repoId -> orgId and delegates to the primary chat handler.
 */
export async function POST(
  req: NextRequest,
  routeProps?: { params?: RouteParams }
): Promise<Response> {
  // 1. Session Authentication Check
  let user;
  try {
    const authData = await requireUser(req);
    user = authData.user;
  } catch {
    return createUnauthorizedResponse("Unauthorized: Authentication required");
  }

  // 2. Resolve repoId from route parameters
  const resolvedParams = routeProps?.params ? await Promise.resolve(routeProps.params) : {};
  const rawRepoId = resolvedParams?.repoId;
  const repoId = Array.isArray(rawRepoId) ? rawRepoId[0] : rawRepoId;

  if (!repoId || !isValidUuid(repoId)) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  // 3. Lookup repo to find owning orgId and active state
  const [repo] = await db
    .select({ id: repos.id, orgId: repos.orgId, isActive: repos.isActive })
    .from(repos)
    .where(eq(repos.id, repoId))
    .limit(1);

  if (!repo || !repo.isActive) {
    return NextResponse.json({ error: "Repository not found or inactive" }, { status: 404 });
  }

  // 4. Verify user RBAC role in owning organization (>= contributor)
  const userRole = await getUserOrgRole(user.id, repo.orgId);
  if (!userRole) {
    return NextResponse.json({ error: "Repository not found or inactive" }, { status: 404 });
  }
  if (!hasRequiredRole(userRole, "contributor")) {
    return createForbiddenResponse("Forbidden: Insufficient permissions");
  }

  const denial = await enforceOrgIpAllowlist(req, repo.orgId);
  if (denial) return denial;

  // 5. Delegate execution to primary chat route handler
  return chatPost(req, {
    params: Promise.resolve({ orgId: repo.orgId, repoId: repo.id }),
  });
}
