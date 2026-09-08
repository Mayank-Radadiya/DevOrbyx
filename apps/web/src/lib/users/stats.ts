import { and, count, desc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db, issues, repos, runs, users } from "@/db";

/**
 * Contributor stats data access (Task 192).
 *
 * Factual definitions — no composite scores, no gamification:
 * - runsTriggered: every run row triggered by the user.
 * - issuesSolved: runs with status `completed` tied to an issue.
 * - totalPrsMerged: `completed` runs that produced a PR number.
 * - aiAssistedPrsMerged: subset above where a named model ran
 *   (modelName != 'unassigned'). Every run is AI-driven; this excludes
 *   rows that never reached model execution.
 *
 * Counts are public-repo only (no requester on this path). The activity feed
 * joins repos with the same public predicate; orphan/private runs drop out.
 * Deep links into dashboard run pages stay behind the existing auth guard.
 */

export const PROFILE_ACTIVITY_LIMIT = 20;

export interface ContributorStats {
  issuesSolved: number;
  totalPrsMerged: number;
  aiAssistedPrsMerged: number;
  runsTriggered: number;
}

export interface ProfileActivityItem {
  id: string;
  status: string;
  createdAt: string;
  repoFullName: string | null;
  issueTitle: string | null;
  prUrl: string | null;
  prNumber: number | null;
}

export interface ContributorProfile {
  user: {
    id: string;
    githubUsername: string;
    avatarUrl: string | null;
    createdAt: string;
  };
  stats: ContributorStats;
  recentActivity: ProfileActivityItem[];
}

export const EMPTY_STATS: ContributorStats = {
  issuesSolved: 0,
  totalPrsMerged: 0,
  aiAssistedPrsMerged: 0,
  runsTriggered: 0,
};

export function hasActivity(stats: ContributorStats, activity: ProfileActivityItem[]): boolean {
  return (
    activity.length > 0 ||
    stats.issuesSolved > 0 ||
    stats.totalPrsMerged > 0 ||
    stats.runsTriggered > 0
  );
}

export async function getContributorProfileByUsername(
  username: string
): Promise<ContributorProfile | null> {
  const normalized = username.trim();
  if (!normalized || normalized.length > 255) return null;

  // Case-insensitive exact match (GitHub handles are case-insensitive).
  // lower() equality avoids ilike wildcard injection via %/_.
  const [user] = await db
    .select({
      id: users.id,
      githubUsername: users.githubUsername,
      avatarUrl: users.avatarUrl,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(and(sql`lower(${users.githubUsername}) = lower(${normalized})`, isNull(users.deletedAt)))
    .limit(1);

  if (!user) return null;

  // Public profile: no requester context, so only public repos count.
  // Matches Task 191 unauthenticated predicate (isPrivate=false OR NULL).
  const publicRepo = sql`(${repos.isPrivate} = false OR ${repos.isPrivate} IS NULL)`;
  const triggered = eq(runs.triggeredByUserId, user.id);
  const publicTriggered = and(triggered, publicRepo);
  const completedByUser = and(triggered, publicRepo, eq(runs.status, "completed"));
  const mergedPr = and(
    triggered,
    publicRepo,
    eq(runs.status, "completed"),
    isNotNull(runs.prNumber)
  );

  const [[runsRow], [issuesRow], [prsRow], [aiPrsRow], rows] = await Promise.all([
    db
      .select({ total: count() })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(publicTriggered),
    db
      .select({ total: count() })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(and(completedByUser, isNotNull(runs.issueId))),
    db
      .select({ total: count() })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(mergedPr),
    db
      .select({ total: count() })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(and(mergedPr, ne(runs.modelName, "unassigned"))),
    db
      .select({
        id: runs.id,
        status: runs.status,
        createdAt: runs.createdAt,
        prUrl: runs.prUrl,
        prNumber: runs.prNumber,
        repoFullName: repos.fullName,
        issueTitle: issues.title,
      })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .leftJoin(issues, eq(runs.issueId, issues.id))
      .where(publicTriggered)
      .orderBy(desc(runs.createdAt))
      .limit(PROFILE_ACTIVITY_LIMIT),
  ]);

  return {
    user: {
      id: user.id,
      githubUsername: user.githubUsername,
      avatarUrl: user.avatarUrl,
      createdAt: user.createdAt.toISOString(),
    },
    stats: {
      issuesSolved: issuesRow?.total ?? 0,
      totalPrsMerged: prsRow?.total ?? 0,
      aiAssistedPrsMerged: aiPrsRow?.total ?? 0,
      runsTriggered: runsRow?.total ?? 0,
    },
    recentActivity: rows.map((row) => ({
      id: row.id,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      repoFullName: row.repoFullName,
      issueTitle: row.issueTitle,
      prUrl: row.prUrl,
      prNumber: row.prNumber,
    })),
  };
}
