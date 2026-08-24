import { NextResponse, type NextRequest } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db, issues, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";

export const dynamic = "force-dynamic";

const MAX_LIMIT = 200;

/**
 * GET /api/orgs/[orgId]/issues
 * Org-wide issue listing for pickers/overviews. Viewer+.
 * Query: ?page=1&pageSize=50 (pageSize capped at 200).
 */
export const GET = withRole("viewer", async (req: NextRequest, { orgId }) => {
  const { searchParams } = new URL(req.url);
  const page = Math.max(Number(searchParams.get("page") ?? 1) || 1, 1);
  const pageSize = Math.min(
    Math.max(Number(searchParams.get("pageSize") ?? 50) || 50, 1),
    MAX_LIMIT
  );

  try {
    const rows = await db
      .select({
        id: issues.id,
        number: issues.githubIssueNumber,
        title: issues.title,
        state: issues.state,
        updatedAt: issues.updatedAt,
      })
      .from(issues)
      .innerJoin(repos, eq(issues.repoId, repos.id))
      .where(eq(repos.orgId, orgId))
      .orderBy(desc(issues.updatedAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    return NextResponse.json({ success: true, data: rows });
  } catch (err) {
    console.error("[org issues GET]", err);
    return NextResponse.json({ error: "Failed to load issues" }, { status: 500 });
  }
});
