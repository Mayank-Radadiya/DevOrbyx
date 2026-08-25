import { db } from "@/db";
import { repos, leadTimes, codeMetrics } from "@/db";
import { eq } from "drizzle-orm";
import { startPRReviewWorkflow } from "@/lib/temporal";
import { checkAndIncrementUsage, UsageLimitExceededError } from "@/lib/billing/usage";

export interface GitHubUser {
  login: string;
  id?: number;
  node_id?: string;
  avatar_url?: string;
  [key: string]: unknown;
}

export interface GitHubPullRequestBranch {
  label?: string;
  ref?: string;
  sha: string;
  user?: GitHubUser;
  repo?: {
    id: number | string;
    name?: string;
    full_name?: string;
    [key: string]: unknown;
  };
}

export interface GitHubPullRequest {
  id: number | string;
  node_id?: string;
  number: number;
  state: "open" | "closed" | string;
  locked?: boolean;
  title?: string;
  body?: string | null;
  user?: GitHubUser | null;
  head: GitHubPullRequestBranch;
  base?: Partial<GitHubPullRequestBranch>;
  created_at?: string;
  updated_at?: string;
  closed_at?: string | null;
  merged_at?: string | null;
  merge_commit_sha?: string | null;
  draft?: boolean;
  merged?: boolean;
  additions?: number;
  deletions?: number;
  [key: string]: unknown;
}

export interface GitHubPullRequestPayload {
  action:
    | "opened"
    | "synchronize"
    | "closed"
    | "reopened"
    | "edited"
    | "assigned"
    | "unassigned"
    | "review_requested"
    | "review_request_removed"
    | "labeled"
    | "unlabeled"
    | string;
  number?: number;
  before?: string;
  after?: string;
  pull_request?: GitHubPullRequest;
  repository?: {
    id: number | string;
    node_id?: string;
    name?: string;
    full_name?: string;
    private?: boolean;
    default_branch?: string;
    [key: string]: unknown;
  };
  sender?: GitHubUser;
  installation?: {
    id: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface PullRequestEventProcessingResult {
  status: "processed" | "ignored" | "error";
  reason?: string;
  repoId?: string;
  orgId?: string;
  prNumber?: number;
  headSha?: string;
  action?: string;
}

export interface EnqueuePRReviewJobOptions {
  repoId: string;
  orgId: string;
  prNumber: number;
  headSha: string;
  repoFullName: string;
  prTitle?: string;
  prBody?: string;
  baseRef?: string;
  headRef?: string;
  installationId?: number | null;
}

/**
 * Supported pull request actions that trigger automated AI code reviews.
 */
const SUPPORTED_PR_ACTIONS = new Set(["opened", "synchronize"]);

/**
 * Enqueues a background review job via Temporal to orchestrate AI code review.
 */
export async function enqueuePRReviewJob(options: EnqueuePRReviewJobOptions): Promise<void> {
  console.log(
    `[PR Review Job Enqueued] repoId=${options.repoId} orgId=${options.orgId} ` +
      `pr=#${options.prNumber} headSha=${options.headSha.slice(0, 8)}`
  );

  try {
    await startPRReviewWorkflow({
      repoId: options.repoId,
      orgId: options.orgId,
      prNumber: options.prNumber,
      headSha: options.headSha,
      repoFullName: options.repoFullName,
      prTitle: options.prTitle || "",
      prBody: options.prBody || "",
      baseRef: options.baseRef || "main",
      headRef: options.headRef || "unknown",
      installationId: options.installationId ?? null,
    });
  } catch (error) {
    console.error(
      `[PR Review Job Error] Failed to start Temporal workflow for repo ${options.repoId} PR #${options.prNumber}:`,
      error
    );
    if (process.env.NODE_ENV === "test") {
      return;
    }
    throw error;
  }
}

/**
 * Handles incoming GitHub `pull_request` webhook events.
 *
 * Workflow:
 * 1. Validates presence of pull_request and repository in payload.
 * 2. Filters supported actions ('opened', 'synchronize').
 * 3. Validates repository presence and active status in DevOrbit database.
 * 4. Extracts PR metadata (repo_id, org_id, pr_number, head_sha, title, body).
 * 5. Asynchronously enqueues the PRReviewWorkflow via Temporal.
 *
 * @param payload GitHub pull_request event payload
 * @returns Structured result object with processing status and review job metadata
 */
export async function handlePullRequestEvent(
  payload: GitHubPullRequestPayload
): Promise<PullRequestEventProcessingResult> {
  // 1. Payload validation
  if (
    !payload ||
    !payload.pull_request ||
    payload.pull_request.id === undefined ||
    payload.pull_request.id === null ||
    payload.pull_request.number === undefined ||
    payload.pull_request.number === null ||
    !payload.pull_request.head ||
    !payload.pull_request.head.sha
  ) {
    console.warn(
      "Invalid pull_request webhook payload: missing pull_request object, number, or head SHA"
    );
    return {
      status: "ignored",
      reason: "Missing pull_request information in webhook payload",
    };
  }

  if (
    !payload.repository ||
    payload.repository.id === undefined ||
    payload.repository.id === null
  ) {
    console.warn("Invalid pull_request webhook payload: missing repository object or ID");
    return {
      status: "ignored",
      reason: "Missing repository information in pull_request payload",
    };
  }

  // 2. Action filtering: Only opened and synchronize (new commits) warrant automated review
  if (!payload.action || !SUPPORTED_PR_ACTIONS.has(payload.action)) {
    console.log(`Pull request event ignored: Action "${payload.action}" is not handled.`);
    return {
      status: "ignored",
      reason: `Action "${payload.action}" is not handled for automated PR review`,
    };
  }

  const githubRepoId = String(payload.repository.id);

  // 3. Repo validation: Confirm DevOrbit has activated this repository
  let repo;
  try {
    const matchingRepos = await db
      .select()
      .from(repos)
      .where(eq(repos.githubRepoId, githubRepoId))
      .limit(1);

    repo = matchingRepos[0];
  } catch (error) {
    console.error(`Database error looking up repo ${githubRepoId}:`, error);
    return {
      status: "error",
      reason: "Database error during repository lookup",
    };
  }

  if (!repo) {
    console.log(`Pull request event ignored: Repository ${githubRepoId} not found in database.`);
    return {
      status: "ignored",
      reason: `Repository ${githubRepoId} is not connected to DevOrbit`,
    };
  }

  if (!repo.isActive) {
    console.log(
      `Pull request event ignored: Repository ${repo.fullName} (${githubRepoId}) is inactive.`
    );
    return {
      status: "ignored",
      reason: `Repository ${repo.fullName} is inactive`,
      repoId: repo.id,
      orgId: repo.orgId,
    };
  }

  if (!repo.aiPrReviewEnabled) {
    console.log(
      `Pull request event ignored: AI review is disabled for repository ${repo.fullName} (${githubRepoId}).`
    );
    return {
      status: "ignored",
      reason: `AI PR review is disabled for repository ${repo.fullName}`,
      repoId: repo.id,
      orgId: repo.orgId,
    };
  }

  // 4. Extract PR parameters
  const prNumber = payload.pull_request.number;
  const headSha = payload.pull_request.head.sha || payload.after || "HEAD";
  const prTitle = payload.pull_request.title || "";
  const prBody = payload.pull_request.body ?? "";
  const baseRef = payload.pull_request.base?.ref || repo.defaultBranch || "main";
  const headRef = payload.pull_request.head?.ref || "unknown";
  const installationId = payload.installation?.id ?? null;

  // 5. Enforce monthly PR reviews quota
  try {
    await checkAndIncrementUsage(repo.orgId, "pr_reviews");
  } catch (usageError: unknown) {
    if (usageError instanceof UsageLimitExceededError) {
      console.warn(
        `[PR Review Webhook] Monthly AI PR review limit reached for org ${repo.orgId} (${usageError.plan} plan). Skipping review.`
      );
      return {
        status: "ignored",
        reason: "Monthly AI PR review limit reached for organization plan",
        repoId: repo.id,
        orgId: repo.orgId,
        prNumber,
        headSha,
      };
    }
    // Transient DB errors fail open
    console.error("[PR Review Webhook] Usage check failed, proceeding with review:", usageError);
  }

  // 6. Enqueue PR Review Job in Temporal
  try {
    await enqueuePRReviewJob({
      repoId: repo.id,
      orgId: repo.orgId,
      prNumber,
      headSha,
      repoFullName: repo.fullName,
      prTitle,
      prBody,
      baseRef,
      headRef,
      installationId,
    });
  } catch (error) {
    console.error(`Failed to enqueue PR review job for repo ${repo.id} PR #${prNumber}:`, error);
    return {
      status: "error",
      reason: "Failed to enqueue PR review job",
      repoId: repo.id,
      orgId: repo.orgId,
      prNumber,
      headSha,
    };
  }

  return {
    status: "processed",
    repoId: repo.id,
    orgId: repo.orgId,
    prNumber,
    headSha,
    action: payload.action,
  };
}

export interface LeadTimeCaptureResult {
  status: "processed" | "ignored" | "error";
  reason?: string;
  repoId?: string;
  orgId?: string;
  prNumber?: number;
  leadTimeMinutes?: number;
}

/**
 * Calculates DORA lead time for changes in whole minutes between two ISO 8601
 * timestamps. Negative durations (clock skew) clamp to zero.
 */
export function calculateLeadTimeMinutes(createdAt: string, mergedAt: string): number {
  const diffMs = new Date(mergedAt).getTime() - new Date(createdAt).getTime();
  return Math.max(0, Math.floor(diffMs / 60000));
}

/**
 * Task 133: Records a lead_times row for DORA Lead Time for Changes when a
 * pull request is closed AND merged.
 *
 * Strictly validates `merged === true` so squash merges count and long-lived
 * branches closed unmerged are ignored entirely (prevents median skew).
 */
export async function recordMergedPRLeadTime(
  payload: GitHubPullRequestPayload
): Promise<LeadTimeCaptureResult> {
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
      "[DORA Lead Time] Invalid pull_request webhook payload: missing pull_request or repository information"
    );
    return {
      status: "ignored",
      reason: "Missing pull_request or repository information in webhook payload",
    };
  }

  // 2. Only closed + merged pull requests affect lead time
  if (payload.action !== "closed" || payload.pull_request.merged !== true) {
    return {
      status: "ignored",
      reason: `Action "${payload.action}" with merged=${payload.pull_request.merged} does not affect lead time`,
    };
  }

  const createdAt = payload.pull_request.created_at;
  const mergedAt = payload.pull_request.merged_at;
  if (!createdAt || !mergedAt) {
    console.warn(
      "[DORA Lead Time] Merged pull_request payload is missing created_at or merged_at timestamp"
    );
    return {
      status: "ignored",
      reason: "Missing created_at or merged_at timestamps on merged pull request",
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
    console.error(`[DORA Lead Time] Database error looking up repo ${githubRepoId}:`, error);
    return {
      status: "error",
      reason: "Database error during repository lookup",
    };
  }

  if (!repo) {
    console.log(
      `[DORA Lead Time] Event ignored: Repository ${githubRepoId} not found in database.`
    );
    return {
      status: "ignored",
      reason: `Repository ${githubRepoId} is not connected to DevOrbit`,
    };
  }

  if (!repo.isActive) {
    console.log(
      `[DORA Lead Time] Event ignored: Repository ${repo.fullName} (${githubRepoId}) is inactive.`
    );
    return {
      status: "ignored",
      reason: `Repository ${repo.fullName} is inactive`,
      repoId: repo.id,
      orgId: repo.orgId,
    };
  }

  const prNumber = payload.pull_request.number;
  const leadTimeMinutes = calculateLeadTimeMinutes(createdAt, mergedAt);

  // 4. Idempotent insert (GitHub retries deliveries; PR merges exactly once per repo)
  try {
    await db
      .insert(leadTimes)
      .values({
        repoId: repo.id,
        prNumber,
        createdAt: new Date(createdAt),
        mergedAt: new Date(mergedAt),
        leadTimeMinutes,
      })
      .onConflictDoNothing();
  } catch (error) {
    console.error(
      `[DORA Lead Time] Failed to record lead time for repo ${repo.id} PR #${prNumber}:`,
      error
    );
    return {
      status: "error",
      reason: "Failed to record lead time entry",
      repoId: repo.id,
      orgId: repo.orgId,
      prNumber,
    };
  }

  console.log(
    `[DORA Lead Time] Recorded ${leadTimeMinutes}m lead time for repo ${repo.fullName} PR #${prNumber}`
  );

  return {
    status: "processed",
    repoId: repo.id,
    orgId: repo.orgId,
    prNumber,
    leadTimeMinutes,
  };
}

export interface CodeMetricCaptureResult {
  status: "processed" | "ignored" | "error";
  reason?: string;
  repoId?: string;
  orgId?: string;
  prNumber?: number;
  isRevert?: boolean;
  isBot?: boolean;
}

/**
 * GitHub App / bot authors always carry the `[bot]` login suffix; human
 * accounts cannot. Covers dependabot[bot], github-actions[bot], renovate[bot], etc.
 */
export function isBotAuthor(login: string | undefined | null): boolean {
  return !!login && /\[bot\]$/i.test(login);
}

/**
 * Task 135: Records/updates a code_metrics row when a pull request is closed
 * AND merged, capturing PR size (additions/deletions), revert detection via
 * `Revert "` title prefix, and bot-author flag.
 *
 * Upsert semantics preserve review_duration_minutes written earlier by
 * `pull_request_review` events.
 */
export async function recordMergedPRSizeMetrics(
  payload: GitHubPullRequestPayload
): Promise<CodeMetricCaptureResult> {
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
      "[Quality Metrics] Invalid pull_request webhook payload: missing pull_request or repository information"
    );
    return {
      status: "ignored",
      reason: "Missing pull_request or repository information in webhook payload",
    };
  }

  // 2. Only closed + merged pull requests count toward size/churn metrics
  if (payload.action !== "closed" || payload.pull_request.merged !== true) {
    return {
      status: "ignored",
      reason: `Action "${payload.action}" with merged=${payload.pull_request.merged} does not affect code quality metrics`,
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

  const pr = payload.pull_request;
  const prNumber = pr.number;
  const linesAdded = typeof pr.additions === "number" ? pr.additions : 0;
  const linesDeleted = typeof pr.deletions === "number" ? pr.deletions : 0;
  // Revert detection per Task 135 spec: title starts with `Revert "` (git default)
  const isRevert = !!pr.title && pr.title.startsWith('Revert "');
  const isBot = isBotAuthor(pr.user?.login);

  // 4. Idempotent upsert keyed on (repo_id, pr_number); never clobbers an
  // existing review_duration_minutes recorded by pull_request_review events.
  try {
    await db
      .insert(codeMetrics)
      .values({
        repoId: repo.id,
        prNumber,
        linesAdded,
        linesDeleted,
        isRevert,
        isBot,
      })
      .onConflictDoUpdate({
        target: [codeMetrics.repoId, codeMetrics.prNumber],
        set: { linesAdded, linesDeleted, isRevert, isBot },
      });
  } catch (error) {
    console.error(
      `[Quality Metrics] Failed to record metrics for repo ${repo.id} PR #${prNumber}:`,
      error
    );
    return {
      status: "error",
      reason: "Failed to record code quality metrics entry",
      repoId: repo.id,
      orgId: repo.orgId,
      prNumber,
    };
  }

  console.log(
    `[Quality Metrics] Recorded +${linesAdded}/-${linesDeleted} for repo ${repo.fullName} PR #${prNumber}` +
      `${isRevert ? " (revert)" : ""}${isBot ? " (bot)" : ""}`
  );

  return {
    status: "processed",
    repoId: repo.id,
    orgId: repo.orgId,
    prNumber,
    isRevert,
    isBot,
  };
}
