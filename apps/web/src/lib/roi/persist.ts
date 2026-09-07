import { and, eq } from "drizzle-orm";
import { db, issues, repos, roiMetrics, runs } from "@/db";
import type { GitHubPullRequestPayload } from "../webhooks/pull_request";
import { calculateDevHoursSaved, calculateTimeToResolutionSeconds } from "./calculator";
import { getBaselineMedianSeconds, toDifficulty } from "./queries";

export interface RoiCaptureResult {
  status: "processed" | "ignored" | "error";
  reason?: string;
  repoId?: string;
  orgId?: string;
  prNumber?: number;
}

/**
 * Task 197: Persists one roi_metrics row when an AI-assisted pull request is
 * merged. The linked run is found via `runs.repo_id + runs.pr_number`
 * (written by the API at PR-publish time); rows without a linked run are
 * still recorded with zero cost so merges are never silently dropped.
 *
 * Idempotent upsert on (repo_id, pr_number) — late-arriving run/cost data
 * refreshes the row on GitHub delivery retries.
 */
export async function recordRoiMetric(
  payload: GitHubPullRequestPayload
): Promise<RoiCaptureResult> {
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
      "[ROI] Invalid pull_request webhook payload: missing pull_request or repository information"
    );
    return {
      status: "ignored",
      reason: "Missing pull_request or repository information in webhook payload",
    };
  }

  // 2. Only closed + merged pull requests count toward ROI
  if (payload.action !== "closed" || payload.pull_request.merged !== true) {
    return {
      status: "ignored",
      reason: `Action "${payload.action}" with merged=${payload.pull_request.merged} does not affect ROI metrics`,
    };
  }

  const mergedAt = payload.pull_request.merged_at;
  if (!mergedAt) {
    console.warn("[ROI] Merged pull_request payload is missing merged_at timestamp");
    return {
      status: "ignored",
      reason: "Missing merged_at timestamp on merged pull request",
    };
  }

  const githubRepoId = String(payload.repository.id);

  // 3. Repo validation: Confirm the repository is connected and active
  let repo;
  try {
    const matchingRepos = await db
      .select()
      .from(repos)
      .where(eq(repos.githubRepoId, githubRepoId))
      .limit(1);

    repo = matchingRepos[0];
  } catch (error) {
    console.error(`[ROI] Database error looking up repo ${githubRepoId}:`, error);
    return {
      status: "error",
      reason: "Database error during repository lookup",
    };
  }

  if (!repo) {
    console.log(`[ROI] Event ignored: Repository ${githubRepoId} not in database.`);
    return {
      status: "ignored",
      reason: `Repository ${githubRepoId} is not connected to DevOrbit`,
    };
  }

  if (!repo.isActive) {
    console.log(`[ROI] Event ignored: Repository ${repo.fullName} (${githubRepoId}) is inactive.`);
    return {
      status: "ignored",
      reason: `Repository ${repo.fullName} is inactive`,
      repoId: repo.id,
      orgId: repo.orgId,
    };
  }

  const prNumber = payload.pull_request.number;

  // 4. Link the AI run that opened this PR (repo_id + pr_number written at publish time)
  let run: { id: string; issueId: string | null; totalCost: string } | undefined;
  let issue: {
    id: string;
    createdAt: Date;
    aiTriage: unknown;
  } | null = null;
  try {
    const matchingRuns = await db
      .select({ id: runs.id, issueId: runs.issueId, totalCost: runs.totalCost })
      .from(runs)
      .where(and(eq(runs.repoId, repo.id), eq(runs.prNumber, prNumber)))
      .limit(1);
    run = matchingRuns[0];
    if (run?.issueId) {
      const matchingIssues = await db
        .select({ id: issues.id, createdAt: issues.createdAt, aiTriage: issues.aiTriage })
        .from(issues)
        .where(eq(issues.id, run.issueId))
        .limit(1);
      const found = matchingIssues[0];
      if (found) issue = { id: found.id, createdAt: found.createdAt, aiTriage: found.aiTriage };
    }
  } catch (error) {
    console.error(`[ROI] Database error linking run for repo ${repo.id} PR #${prNumber}:`, error);
    return {
      status: "error",
      reason: "Database error during run linkage lookup",
      repoId: repo.id,
      orgId: repo.orgId,
      prNumber,
    };
  }

  // 5. AI cost + hours saved (null baseline → null savings, row still recorded)
  const aiCostUsd = run ? String(Number(run.totalCost) || 0) : "0.000000";
  const difficulty = toDifficulty((issue?.aiTriage as { difficulty?: unknown } | null)?.difficulty);
  let humanHoursSaved: string | null = null;
  if (issue && difficulty !== "unknown") {
    try {
      const baseline = await getBaselineMedianSeconds(repo.orgId, difficulty);
      const aiSeconds = calculateTimeToResolutionSeconds(issue.createdAt, new Date(mergedAt));
      const hours = calculateDevHoursSaved(aiSeconds, baseline);
      humanHoursSaved = hours === null ? null : String(hours);
    } catch (error) {
      // Baseline failure must not block the cost row
      console.error(`[ROI] Baseline lookup failed for repo ${repo.id} PR #${prNumber}:`, error);
    }
  }

  try {
    await db
      .insert(roiMetrics)
      .values({
        repoId: repo.id,
        prNumber,
        prTitle: payload.pull_request.title ?? "",
        mergedAt: new Date(mergedAt),
        runId: run?.id ?? null,
        issueId: issue?.id ?? null,
        aiCostUsd,
        humanHoursSaved,
      })
      .onConflictDoUpdate({
        target: [roiMetrics.repoId, roiMetrics.prNumber],
        set: {
          prTitle: payload.pull_request.title ?? "",
          mergedAt: new Date(mergedAt),
          runId: run?.id ?? null,
          issueId: issue?.id ?? null,
          aiCostUsd,
          humanHoursSaved,
        },
      });
  } catch (error) {
    console.error(`[ROI] Failed to record metric for repo ${repo.id} PR #${prNumber}:`, error);
    return {
      status: "error",
      reason: "Failed to record ROI metric entry",
      repoId: repo.id,
      orgId: repo.orgId,
      prNumber,
    };
  }

  console.log(
    `[ROI] Recorded $${aiCostUsd} / ${humanHoursSaved ?? "?"}h saved for repo ${repo.fullName} PR #${prNumber}`
  );

  return {
    status: "processed",
    repoId: repo.id,
    orgId: repo.orgId,
    prNumber,
  };
}
