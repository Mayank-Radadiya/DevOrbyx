import { NextResponse, type NextRequest } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db, repos } from "@/db";
import { withApiKey } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/orgs/[orgId]/repos
 *
 * Public REST API: lists all synchronized repositories for the organization.
 * Secured exclusively by an Organization API Key (`Authorization: Bearer do_org_...`)
 * with the `read:repos` scope.
 */
export const GET = withApiKey("read:repos", async (_req: NextRequest, { orgId }) => {
  try {
    const rows = await db
      .select({
        id: repos.id,
        fullName: repos.fullName,
        defaultBranch: repos.defaultBranch,
        githubRepoId: repos.githubRepoId,
        isActive: repos.isActive,
        ingestionStatus: repos.ingestionStatus,
        createdAt: repos.createdAt,
        updatedAt: repos.updatedAt,
      })
      .from(repos)
      .where(eq(repos.orgId, orgId))
      .orderBy(desc(repos.createdAt));

    return NextResponse.json({ data: rows }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to retrieve repositories" }, { status: 500 });
  }
});
