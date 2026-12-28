import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, repos } from "@/db";
import { requireUser, createUnauthorizedResponse } from "@/lib/auth-utils";
import { createForbiddenResponse } from "@/lib/api-middlewares";
import { enforceOrgIpAllowlist } from "@/lib/ip-allowlist";
import { getUserOrgRole, hasRequiredRole, isValidUuid } from "@/lib/rbac";
import { POST as planPost } from "@/app/api/orgs/[orgId]/repos/[repoId]/issues/[issueId]/plan/route";

export const dynamic = "force-dynamic";

/**
 * POST /api/repos/[repoId]/issues/[issueId]/plan
 *
 * Spec-path alias route for work plan generation (Task 68 / Task 155).
 * Resolves repoId -> orgId and delegates to the primary plan route handler.
 */
export async function POST(
  req: NextRequest,
  routeProps?: {
    params?: Promise<Record<string, string | string[]>> | Record<string, string | string[]>;
  }
): Promise<Response> {
  let user;
  try {
    const authData = await requireUser(req);
    user = authData.user;
  } catch {
    return createUnauthorizedResponse("Unauthorized: Authentication required");
  }

  const resolvedParams = routeProps?.params ? await Promise.resolve(routeProps.params) : {};
  const rawRepoId = resolvedParams?.repoId;
  const repoId = Array.isArray(rawRepoId) ? rawRepoId[0] : rawRepoId;
  const rawIssueId = resolvedParams?.issueId;
  const issueId = Array.isArray(rawIssueId) ? rawIssueId[0] : rawIssueId;

  if (!repoId || !isValidUuid(repoId) || !issueId || !isValidUuid(issueId)) {
    return NextResponse.json({ error: "Invalid repository or issue ID" }, { status: 400 });
  }

  const [repo] = await db
    .select({ id: repos.id, orgId: repos.orgId, isActive: repos.isActive })
    .from(repos)
    .where(eq(repos.id, repoId))
    .limit(1);

  if (!repo || !repo.isActive) {
    return NextResponse.json({ error: "Repository not found or inactive" }, { status: 404 });
  }

  const userRole = await getUserOrgRole(user.id, repo.orgId);
  if (!userRole) {
    return NextResponse.json({ error: "Repository not found or inactive" }, { status: 404 });
  }
  if (!hasRequiredRole(userRole, "contributor")) {
    return createForbiddenResponse("Forbidden: Insufficient permissions");
  }

  const denial = await enforceOrgIpAllowlist(req, repo.orgId);
  if (denial) return denial;

  return planPost(req, {
    params: Promise.resolve({ orgId: repo.orgId, repoId: repo.id, issueId }),
  });
}
