import { NextResponse, type NextRequest } from "next/server";
import { getUserContributorStats } from "@/db";
import { checkIsSuperAdmin, getServerSession } from "@/lib/auth-utils";

export const dynamic = "force-dynamic";

/**
 * GET /api/users/[userId]/stats
 *
 * Task 191: Retrieves strictly factual contribution metrics for a user:
 * - issues_solved: Count of closed issues where the user was assignee or linked PR author
 * - prs_merged_total: Count of merged PRs authored by user + AI PRs
 * - prs_merged_ai: Count of merged PRs where user approved or triggered a DevOrbit run
 * - runs_triggered: Count of DevOrbit runs initiated by user
 *
 * Enforces repository visibility: only includes metrics from public repos
 * unless the requesting user belongs to the repo's organization or is a super admin.
 * Unrecognized or zero-activity users return a zero-state JSON with HTTP 200.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> | { userId: string } }
) {
  const resolvedParams = await Promise.resolve(context.params);
  const userId = resolvedParams?.userId;

  let requestingUserId: string | null = null;
  let isSuperAdmin = false;

  try {
    const session = await getServerSession(req);
    if (session?.user?.id) {
      requestingUserId = session.user.id;
      isSuperAdmin = await checkIsSuperAdmin(requestingUserId);
    }
  } catch {
    // Fail safe to unauthenticated requester
  }

  const stats = await getUserContributorStats({
    userId,
    requestingUserId,
    isSuperAdmin,
  });

  return NextResponse.json(stats, { status: 200 });
}
