import { db } from "@/db";
import { repos, codeMetrics } from "@/db";
import { eq, isNull } from "drizzle-orm";
import { calculateLeadTimeMinutes, isBotAuthor, type GitHubPullRequest } from "./pull_request";

export interface GitHubPullRequestReview {
  id?: number | string;
  user?: { login: string; [key: string]: unknown } | null;
  state?: string;
  submitted_at?: string | null;
  [key: string]: unknown;
}

export interface GitHubPullRequestReviewPayload {
  action: "submitted" | "edited" | "dismissed" | string;
  review?: GitHubPullRequestReview;
  pull_request?: GitHubPullRequest;
  repository?: {
    id: number | string;
    full_name?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface ReviewEventProcessingResult {
  status: "processed" | "ignored" | "error";
  reason?: string;
  repoId?: string;
  orgId?: string;
  prNumber?: number;
  reviewDurationMinutes?: number;
}

/**
 * Task 135: Handles GitHub `pull_request_review` webhook events, recording the
 * review turnaround (first review submission minus PR open time) into
 * code_metrics.review_duration_minutes.
 *
 * Only the FIRST non-author review fills the duration (`setWhere` guards
 * against overwrites); self-merged PRs that never receive a review keep null
 * and are excluded from review-time averages downstream.
 */
export async function handlePullRequestReviewEvent(
  payload: GitHubPullRequestReviewPayload
): Promise<ReviewEventProcessingResult> {
  // 1. Payload validation
  if (
    !payload ||
    !payload.pull_request ||
    payload.pull_request.number === undefined ||
    payload.pull_request.number === null ||
    !payload.repository ||
    payload.repository.id === undefined ||
    payload.repository.id === null
  ) {
    console.warn(
      "[Quality Metrics] Invalid pull_request_review webhook payload: missing pull_request or repository information"
    );
    return {
      status: "ignored",
      reason: "Missing pull_request or repository information in webhook payload",
    };
  }

  // 2. Only fresh submissions start the review clock
  if (payload.action !== "submitted") {
    return {
      status: "ignored",
      reason: `Action "${payload.action}" does not affect review turnaround`,
    };
  }

  const createdAt = payload.pull_request.created_at;
  const submittedAt = payload.review?.submitted_at;
  if (!createdAt || !submittedAt) {
    console.warn(
      "[Quality Metrics] pull_request_review payload is missing created_at or submitted_at timestamp"
    );
    return {
      status: "ignored",
      reason: "Missing created_at or submitted_at timestamps on pull request review",
    };
  }

  // 3. Author self-reviews do not count as turnaround
  const reviewerLogin = payload.review?.user?.login;
  const authorLogin = payload.pull_request.user?.login;
  if (reviewerLogin && authorLogin && reviewerLogin === authorLogin) {
    return {
      status: "ignored",
      reason: "Review authored by the PR author does not affect review turnaround",
    };
  }

  const githubRepoId = String(payload.repository.id);

  // 4. Repo validation: Confirm the repository is connected and active
  let repo;
  try {
    const matchingRepos = await db
      .select()
      .from(repos)
      .where(eq(repos.githubRepoId, githubRepoId))
      .limit(1);

    repo = matchingRepos[0];
  } catch (error) {
    console.error(`[Quality Metrics] Database error looking up repo ${githubRepoId}:`, error);
    return {
      status: "error",
      reason: "Database error during repository lookup",
    };
  }

  if (!repo) {
    console.log(`[Quality Metrics] Event ignored: Repository ${githubRepoId} not in database.`);
    return {
      status: "ignored",
      reason: `Repository ${githubRepoId} is not connected to DevOrbit`,
    };
  }

  if (!repo.isActive) {
    console.log(
      `[Quality Metrics] Event ignored: Repository ${repo.fullName} (${githubRepoId}) is inactive.`
    );
    return {
      status: "ignored",
      reason: `Repository ${repo.fullName} is inactive`,
      repoId: repo.id,
      orgId: repo.orgId,
    };
  }

  const prNumber = payload.pull_request.number;
  // Reuses lead-time math: floor to whole minutes, clamp negative skew to zero.
  const reviewDurationMinutes = calculateLeadTimeMinutes(createdAt, submittedAt);

  try {
    await db
      .insert(codeMetrics)
      .values({
        repoId: repo.id,
        prNumber,
        reviewDurationMinutes,
        isBot: isBotAuthor(authorLogin),
      })
      .onConflictDoUpdate({
        target: [codeMetrics.repoId, codeMetrics.prNumber],
        set: { reviewDurationMinutes },
        setWhere: isNull(codeMetrics.reviewDurationMinutes),
      });
  } catch (error) {
    console.error(
      `[Quality Metrics] Failed to record review turnaround for repo ${repo.id} PR #${prNumber}:`,
      error
    );
    return {
      status: "error",
      reason: "Failed to record review turnaround entry",
      repoId: repo.id,
      orgId: repo.orgId,
      prNumber,
    };
  }

  console.log(
    `[Quality Metrics] Recorded ${reviewDurationMinutes}m review turnaround for repo ${repo.fullName} PR #${prNumber}`
  );

  return {
    status: "processed",
    repoId: repo.id,
    orgId: repo.orgId,
    prNumber,
    reviewDurationMinutes,
  };
}
