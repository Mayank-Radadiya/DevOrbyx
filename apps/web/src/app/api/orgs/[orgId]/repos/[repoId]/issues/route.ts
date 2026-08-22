import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db, issues, repos } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const MAX_ISSUES = 200;

/**
 * Safely extracts and validates the target repoId from route parameters.
 */
async function resolveTargetRepoId(params?: RouteParams): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.repoId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * GET /api/orgs/[orgId]/repos/[repoId]/issues
 *
 * Protected with `withRole('viewer')` (any org member).
 * Lists synced GitHub issues for a repository, including AI triage data
 * written by Task 64 (classification / priority / suggested_labels /
 * missing_information / initial_response / potential_culprit_files).
 *
 * Strict Cross-Tenant Isolation:
 * Explicitly matches `id == repoId AND org_id == orgId` before listing issues.
 */
export const GET = withRole("viewer", async (_req: NextRequest, { orgId, params }) => {
  const targetRepoId = await resolveTargetRepoId(params);
  if (!targetRepoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  try {
    const [repo] = await db
      .select({ id: repos.id })
      .from(repos)
      .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!repo) {
      return NextResponse.json(
        { error: "Repository not found in this organization" },
        { status: 404 }
      );
    }

    const rows = await db
      .select()
      .from(issues)
      .where(eq(issues.repoId, targetRepoId))
      .orderBy(desc(issues.updatedAt))
      .limit(MAX_ISSUES);

    // ponytail: hard cap of 200 issues; paginate if repos exceed this
    return NextResponse.json({ success: true, issues: rows }, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to list issues", details: err?.message || "Internal database error" },
      { status: 500 }
    );
  }
});
