import { and, eq, sql } from "drizzle-orm";
import { db } from "../index";
import { issues, orgMemberships, pullRequests, repos, runs, users } from "../schema";

export interface UserStats {
  issues_solved: number;
  prs_merged_total: number;
  prs_merged_ai: number;
  runs_triggered: number;
}

export interface GetUserStatsOptions {
  userId: string;
  requestingUserId?: string | null;
  isSuperAdmin?: boolean;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Task 191: Calculates strictly factual contribution statistics for a given user.
 *
 * Metrics:
 * - issues_solved: Count of closed issues where the user was the assignee or linked PR author.
 * - prs_merged_total: Count of all merged PRs authored by the user across DevOrbit-connected repositories.
 * - prs_merged_ai: Count of merged PRs where the user approved or triggered a DevOrbit run.
 * - runs_triggered: Count of all DevOrbit runs initiated by this user.
 *
 * Enforces repository visibility: only aggregates from public repositories unless the requesting
 * user has explicit organization membership or is a super administrator.
 */
export async function getUserContributorStats({
  userId,
  requestingUserId,
  isSuperAdmin = false,
}: GetUserStatsOptions): Promise<UserStats> {
  const zeroState: UserStats = {
    issues_solved: 0,
    prs_merged_total: 0,
    prs_merged_ai: 0,
    runs_triggered: 0,
  };

  if (!userId || !UUID_REGEX.test(userId)) {
    return zeroState;
  }

  // 1. Target user verification
  const [targetUser] = await db
    .select({
      id: users.id,
      githubUsername: users.githubUsername,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!targetUser) {
    return zeroState;
  }

  const userGithubUsername = targetUser.githubUsername;

  // 2. Repository accessibility predicate
  const repoAccessCondition = isSuperAdmin
    ? sql`TRUE`
    : requestingUserId && UUID_REGEX.test(requestingUserId)
      ? sql`(${repos.isPrivate} = false OR ${repos.isPrivate} IS NULL OR ${repos.orgId} IN (
          SELECT ${orgMemberships.orgId} FROM ${orgMemberships} WHERE ${orgMemberships.userId} = ${requestingUserId}
        ))`
      : sql`(${repos.isPrivate} = false OR ${repos.isPrivate} IS NULL)`;

  // 3. Runs triggered count
  const [runsResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(and(eq(runs.triggeredByUserId, userId), repoAccessCondition));

  const runs_triggered = Number(runsResult?.count ?? 0);

  // 4. AI-assisted PRs merged count
  // A PR is counted as AI-assisted if it is merged, belongs to an accessible repo,
  // and is associated with a DevOrbit run approved or triggered by the user, or explicitly flagged.
  const aiPrsQuery = sql`
    WITH ai_merged_prs AS (
      SELECT pr.repo_id, pr.pr_number
      FROM ${pullRequests} pr
      INNER JOIN ${repos} ON pr.repo_id = ${repos.id}
      LEFT JOIN ${runs} rn
        ON rn.repo_id = pr.repo_id AND (pr.run_id = rn.id OR pr.pr_number = rn.pr_number)
      WHERE pr.merged = true
        AND ${repoAccessCondition}
        AND (
          rn.approved_by_user_id = ${userId}
          OR rn.triggered_by_user_id = ${userId}
          OR (pr.is_ai_assisted = true AND (pr.author_user_id = ${userId} OR pr.author_github_username = ${userGithubUsername}))
        )

      UNION

      SELECT rn.repo_id, rn.pr_number
      FROM ${runs} rn
      INNER JOIN ${repos} ON rn.repo_id = ${repos.id}
      WHERE (rn.approved_by_user_id = ${userId} OR rn.triggered_by_user_id = ${userId})
        AND rn.pr_number IS NOT NULL
        AND ${repoAccessCondition}
        AND (
          EXISTS (
            SELECT 1 FROM ${pullRequests} pr
            WHERE pr.repo_id = rn.repo_id AND pr.pr_number = rn.pr_number AND pr.merged = true
          )
          OR EXISTS (
            SELECT 1 FROM lead_times lt
            WHERE lt.repo_id = rn.repo_id AND lt.pr_number = rn.pr_number
          )
          OR EXISTS (
            SELECT 1 FROM code_metrics cm
            WHERE cm.repo_id = rn.repo_id AND cm.pr_number = rn.pr_number
          )
          OR (
            rn.status = 'completed'
            AND NOT EXISTS (
              SELECT 1 FROM ${pullRequests} pr2
              WHERE pr2.repo_id = rn.repo_id AND pr2.pr_number = rn.pr_number AND pr2.merged = false
            )
          )
        )
    )
    SELECT count(*)::int as count FROM ai_merged_prs
  `;

  const aiPrsResult = await db.execute<{ count: number }>(aiPrsQuery);
  const prs_merged_ai = Number(aiPrsResult[0]?.count ?? 0);

  // 5. Total PRs merged count
  // All merged PRs authored by the user PLUS all AI-assisted merged PRs approved/triggered by user.
  const totalPrsQuery = sql`
    WITH ai_merged_prs AS (
      SELECT pr.repo_id, pr.pr_number
      FROM ${pullRequests} pr
      INNER JOIN ${repos} ON pr.repo_id = ${repos.id}
      LEFT JOIN ${runs} rn
        ON rn.repo_id = pr.repo_id AND (pr.run_id = rn.id OR pr.pr_number = rn.pr_number)
      WHERE pr.merged = true
        AND ${repoAccessCondition}
        AND (
          rn.approved_by_user_id = ${userId}
          OR rn.triggered_by_user_id = ${userId}
          OR (pr.is_ai_assisted = true AND (pr.author_user_id = ${userId} OR pr.author_github_username = ${userGithubUsername}))
        )

      UNION

      SELECT rn.repo_id, rn.pr_number
      FROM ${runs} rn
      INNER JOIN ${repos} ON rn.repo_id = ${repos.id}
      WHERE (rn.approved_by_user_id = ${userId} OR rn.triggered_by_user_id = ${userId})
        AND rn.pr_number IS NOT NULL
        AND ${repoAccessCondition}
        AND (
          EXISTS (
            SELECT 1 FROM ${pullRequests} pr
            WHERE pr.repo_id = rn.repo_id AND pr.pr_number = rn.pr_number AND pr.merged = true
          )
          OR EXISTS (
            SELECT 1 FROM lead_times lt
            WHERE lt.repo_id = rn.repo_id AND lt.pr_number = rn.pr_number
          )
          OR EXISTS (
            SELECT 1 FROM code_metrics cm
            WHERE cm.repo_id = rn.repo_id AND cm.pr_number = rn.pr_number
          )
          OR (
            rn.status = 'completed'
            AND NOT EXISTS (
              SELECT 1 FROM ${pullRequests} pr2
              WHERE pr2.repo_id = rn.repo_id AND pr2.pr_number = rn.pr_number AND pr2.merged = false
            )
          )
        )
    ),
    all_merged_prs AS (
      SELECT pr.repo_id, pr.pr_number
      FROM ${pullRequests} pr
      INNER JOIN ${repos} ON pr.repo_id = ${repos.id}
      WHERE pr.merged = true
        AND ${repoAccessCondition}
        AND (pr.author_user_id = ${userId} OR pr.author_github_username = ${userGithubUsername})

      UNION

      SELECT repo_id, pr_number FROM ai_merged_prs
    )
    SELECT count(*)::int as count FROM all_merged_prs
  `;

  const totalPrsResult = await db.execute<{ count: number }>(totalPrsQuery);
  const prs_merged_total = Number(totalPrsResult[0]?.count ?? 0);

  // 6. Issues solved count
  // Closed issues where user was the assignee OR the linked PR author.
  const issuesSolvedQuery = sql`
    SELECT count(DISTINCT i.id)::int as count
    FROM ${issues} i
    INNER JOIN ${repos} ON i.repo_id = ${repos.id}
    WHERE (i.state = 'closed' OR i.closed_at IS NOT NULL)
      AND ${repoAccessCondition}
      AND (
        i.assignee_user_id = ${userId}
        OR i.assignee_github_username = ${userGithubUsername}
        OR EXISTS (
          SELECT 1 FROM ${pullRequests} pr
          WHERE pr.issue_id = i.id AND pr.repo_id = i.repo_id
            AND (
              pr.author_user_id = ${userId}
              OR pr.author_github_username = ${userGithubUsername}
              OR pr.run_id IN (
                SELECT run_for_pr.id FROM ${runs} run_for_pr
                WHERE run_for_pr.repo_id = pr.repo_id
                  AND (run_for_pr.approved_by_user_id = ${userId}
                    OR run_for_pr.triggered_by_user_id = ${userId})
              )
            )
        )
        OR EXISTS (
          SELECT 1 FROM ${runs} rn
          WHERE rn.issue_id = i.id AND rn.repo_id = i.repo_id
            AND (
              rn.triggered_by_user_id = ${userId}
              OR rn.approved_by_user_id = ${userId}
              OR EXISTS (
                SELECT 1 FROM ${pullRequests} pr2
                WHERE pr2.repo_id = rn.repo_id
                  AND pr2.pr_number = rn.pr_number
                  AND (pr2.author_user_id = ${userId} OR pr2.author_github_username = ${userGithubUsername})
              )
            )
        )
      )
  `;

  const issuesSolvedResult = await db.execute<{ count: number }>(issuesSolvedQuery);
  const issues_solved = Number(issuesSolvedResult[0]?.count ?? 0);

  return {
    issues_solved,
    prs_merged_total,
    prs_merged_ai,
    runs_triggered,
  };
}
