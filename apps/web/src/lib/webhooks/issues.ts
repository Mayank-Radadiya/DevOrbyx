import { db } from "@/db";
import { repos, issues } from "@/db";
import { eq, and } from "drizzle-orm";

export interface GitHubLabel {
  id?: number;
  node_id?: string;
  url?: string;
  name: string;
  color?: string;
  default?: boolean;
  description?: string | null;
}

export interface GitHubUser {
  login: string;
  id?: number;
  node_id?: string;
  avatar_url?: string;
  [key: string]: unknown;
}

export interface GitHubIssue {
  id: number | string;
  node_id?: string;
  number: number;
  title: string;
  user?: GitHubUser | null;
  labels?: Array<GitHubLabel | string>;
  state: "open" | "closed" | string;
  locked?: boolean;
  assignee?: GitHubUser | null;
  assignees?: GitHubUser[];
  comments?: number;
  created_at?: string;
  updated_at?: string;
  closed_at?: string | null;
  body?: string | null;
  pull_request?: unknown;
  [key: string]: unknown;
}

export interface GitHubIssuesPayload {
  action:
    | "opened"
    | "edited"
    | "deleted"
    | "transferred"
    | "pinned"
    | "unpinned"
    | "closed"
    | "reopened"
    | "assigned"
    | "unassigned"
    | "labeled"
    | "unlabeled"
    | "locked"
    | "unlocked"
    | string;
  issue: GitHubIssue;
  repository?: {
    id: number | string;
    node_id?: string;
    name?: string;
    full_name?: string;
    private?: boolean;
    default_branch?: string;
    [key: string]: unknown;
  };
  label?: GitHubLabel;
  sender?: GitHubUser;
  installation?: {
    id: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface IssuesEventProcessingResult {
  status: "processed" | "ignored" | "error";
  reason?: string;
  repoId?: string;
  issueId?: string;
  githubIssueNumber?: number;
  action?: string;
  triageEnqueued?: boolean;
}

/**
 * Set of supported issue lifecycle actions to synchronize in DevOrbit database.
 */
const SUPPORTED_ACTIONS = new Set([
  "opened",
  "edited",
  "closed",
  "reopened",
  "labeled",
  "unlabeled",
]);

/**
 * Normalizes GitHub issue labels into a clean array of string names.
 *
 * @param labels Raw labels array from GitHub payload (objects or strings)
 * @returns Array of non-empty label name strings
 */
export function extractLabelNames(labels?: Array<GitHubLabel | string> | null): string[] {
  if (!labels || !Array.isArray(labels)) {
    return [];
  }
  return labels
    .map((label) => {
      if (typeof label === "string") {
        return label.trim();
      }
      if (label && typeof label === "object" && typeof label.name === "string") {
        return label.name.trim();
      }
      return "";
    })
    .filter((name) => name.length > 0);
}

import { startIssueTriageWorkflow } from "../temporal";

export interface EnqueueAITriageJobOptions {
  repoId: string;
  orgId: string;
  issueNumber: number;
  title: string;
  body?: string;
  issueId?: string;
  repoFullName?: string;
  installationId?: number | null;
  labels?: string[];
}

/**
 * Enqueues a background Temporal workflow to perform AI triage on a newly opened issue.
 *
 * @param issueIdOrOptions Database UUID of the issue, or strongly-typed triage dispatch options
 */
export async function enqueueAITriageJob(
  issueIdOrOptions: string | EnqueueAITriageJobOptions
): Promise<void> {
  if (typeof issueIdOrOptions === "string") {
    console.log(`[AI Triage Job Enqueued] issueId=${issueIdOrOptions}`);
    return;
  }

  await startIssueTriageWorkflow({
    repoId: issueIdOrOptions.repoId,
    orgId: issueIdOrOptions.orgId,
    issueNumber: issueIdOrOptions.issueNumber,
    title: issueIdOrOptions.title,
    body: issueIdOrOptions.body,
    issueId: issueIdOrOptions.issueId,
    repoFullName: issueIdOrOptions.repoFullName,
    installationId: issueIdOrOptions.installationId,
    labels: issueIdOrOptions.labels ?? [],
  });
}

/**
 * Handles incoming GitHub `issues` webhook events.
 *
 * Workflow:
 * 1. Validates presence of issue and repository in payload.
 * 2. Filters supported actions ('opened', 'edited', 'closed', 'reopened', 'labeled', 'unlabeled').
 * 3. Validates repository presence and active status in DevOrbit database.
 * 4. Normalizes and extracts issue metadata (title, body fallback to "", state, labels).
 * 5. Performs idempotent UPSERT (INSERT ... ON CONFLICT (repo_id, github_issue_number) DO UPDATE).
 * 6. Triggers asynchronous AI triage job strictly when action is 'opened'.
 *
 * @param payload GitHub issues webhook payload
 * @returns Structured processing result
 */
export async function handleIssuesEvent(
  payload: GitHubIssuesPayload
): Promise<IssuesEventProcessingResult> {
  // 1. Payload validation
  if (
    !payload ||
    !payload.issue ||
    payload.issue.id === undefined ||
    payload.issue.id === null ||
    payload.issue.number === undefined ||
    payload.issue.number === null
  ) {
    console.warn("Invalid issues webhook payload: missing issue object, id, or number");
    return {
      status: "ignored",
      reason: "Missing issue information in webhook payload",
    };
  }

  if (
    !payload.repository ||
    payload.repository.id === undefined ||
    payload.repository.id === null
  ) {
    console.warn("Invalid issues webhook payload: missing repository object or ID");
    return {
      status: "ignored",
      reason: "Missing repository information in issues payload",
    };
  }

  // 2. Action filtering
  if (!payload.action || !SUPPORTED_ACTIONS.has(payload.action)) {
    console.log(`Issues event ignored: Action "${payload.action}" is not handled.`);
    return {
      status: "ignored",
      reason: `Action "${payload.action}" is not handled for issue synchronization`,
    };
  }

  // 3. Skip pull requests that are sent as issues
  if (payload.issue.pull_request) {
    console.log(`Issues event ignored: Issue #${payload.issue.number} is a pull request.`);
    return {
      status: "ignored",
      reason: "Issue is a pull request",
    };
  }

  const githubRepoId = String(payload.repository.id);

  // 4. Repo validation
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
    console.log(`Issues event ignored: Repository ${githubRepoId} not found in database.`);
    return {
      status: "ignored",
      reason: `Repository ${githubRepoId} is not connected to DevOrbit`,
    };
  }

  if (!repo.isActive) {
    console.log(`Issues event ignored: Repository ${repo.fullName} (${githubRepoId}) is inactive.`);
    return {
      status: "ignored",
      reason: `Repository ${repo.fullName} is inactive`,
      repoId: repo.id,
    };
  }

  // 5. Data extraction and mapping
  const githubIssueId = String(payload.issue.id);
  const githubIssueNumber = payload.issue.number;
  const title = payload.issue.title || "";
  const body = payload.issue.body ?? "";
  const state = payload.issue.state === "closed" ? "closed" : "open";
  const authorGithubUsername = payload.issue.user?.login || "ghost";
  const labels = extractLabelNames(payload.issue.labels);

  // 6. Pre-upsert check to ensure triage idempotency on duplicate 'opened' deliveries
  let existingIssue;
  try {
    const existingMatches = await db
      .select({ id: issues.id })
      .from(issues)
      .where(and(eq(issues.repoId, repo.id), eq(issues.githubIssueNumber, githubIssueNumber)))
      .limit(1);
    existingIssue = existingMatches[0];
  } catch (error) {
    console.error(`Database error checking existing issue #${githubIssueNumber}:`, error);
    return {
      status: "error",
      reason: "Database error during pre-upsert issue lookup",
      repoId: repo.id,
    };
  }

  const isGenuinelyNew = !existingIssue;

  // 7. Database Idempotent Upsert
  let savedIssue;
  try {
    const upsertResult = await db
      .insert(issues)
      .values({
        repoId: repo.id,
        githubIssueId,
        githubIssueNumber,
        title,
        body,
        state,
        authorGithubUsername,
        labels,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [issues.repoId, issues.githubIssueNumber],
        set: {
          githubIssueId,
          title,
          body,
          state,
          labels,
          updatedAt: new Date(),
        },
      })
      .returning();

    savedIssue = upsertResult[0];
  } catch (error) {
    console.error(
      `Database error upserting issue #${githubIssueNumber} for repo ${repo.fullName}:`,
      error
    );
    return {
      status: "error",
      reason: "Database error during issue upsert",
      repoId: repo.id,
    };
  }

  // 8. Enqueue AI Triage strictly on genuinely new 'opened' action (prevent duplicate triage on redelivery)
  // Tasks 163-164: solvability rescore on edit is debounced (same hash or <5min skips
  // the LLM call). Bulk scoring skips already-scored unchanged rows the same way.
  if (payload.action === "edited" && savedIssue?.id) {
    try {
      const { solvabilityHash, shouldRescoreSolvability } = await import("../solvability");
      const [row] = await db
        .select({ aiSolvability: issues.aiSolvability })
        .from(issues)
        .where(and(eq(issues.repoId, repo.id), eq(issues.githubIssueNumber, githubIssueNumber)))
        .limit(1);
      const hash = solvabilityHash(title, body);
      const existing = (row?.aiSolvability ?? null) as Parameters<
        typeof shouldRescoreSolvability
      >[0];
      if (!shouldRescoreSolvability(existing, hash)) {
        console.log(`Solvability rescore debounced for issue #${githubIssueNumber}.`);
      }
    } catch (err) {
      console.error("[Solvability] debounce check failed open:", err);
    }
  }
  // Task 180: Defer automated triage if the issue is an AI-drafted intake issue (devorbit-intake label)
  let triageEnqueued = false;
  const isDraftIntake = labels.some((l) => l.toLowerCase() === "devorbit-intake");

  if (payload.action === "opened" && isGenuinelyNew && savedIssue?.id) {
    if (isDraftIntake) {
      console.log(
        `AI triage deferred for draft intake issue #${githubIssueNumber} in repo ${repo.fullName} (devorbit-intake label present).`
      );
    } else if (!repo.aiIssueTriageEnabled) {
      console.log(
        `AI triage disabled for repo ${repo.fullName}; skipping triage for issue #${githubIssueNumber}.`
      );
    } else {
      try {
        await enqueueAITriageJob({
          repoId: repo.id,
          orgId: repo.orgId,
          issueNumber: githubIssueNumber,
          title,
          body,
          issueId: savedIssue.id,
          repoFullName: repo.fullName,
          installationId: payload.installation?.id ?? null,
          labels,
        });
        triageEnqueued = true;
      } catch (error) {
        console.error(`Failed to enqueue AI triage job for issue ${savedIssue.id}:`, error);
      }
    }
  } else if (
    payload.action === "unlabeled" &&
    payload.label?.name?.toLowerCase() === "devorbit-intake" &&
    savedIssue?.id
  ) {
    // When devorbit-intake label is removed on GitHub, the draft is confirmed by human review
    if (!repo.aiIssueTriageEnabled) {
      console.log(
        `AI triage disabled for repo ${repo.fullName}; skipping triage for confirmed issue #${githubIssueNumber}.`
      );
    } else {
      try {
        await enqueueAITriageJob({
          repoId: repo.id,
          orgId: repo.orgId,
          issueNumber: githubIssueNumber,
          title,
          body,
          issueId: savedIssue.id,
          repoFullName: repo.fullName,
          installationId: payload.installation?.id ?? null,
          labels: labels.filter((l) => l.toLowerCase() !== "devorbit-intake"),
        });
        triageEnqueued = true;
      } catch (error) {
        console.error(
          `Failed to enqueue AI triage job for confirmed issue ${savedIssue.id}:`,
          error
        );
      }
    }
  }

  console.log(
    `Processed issues.${payload.action} for repo ${repo.fullName} ` +
      `issue #${githubIssueNumber} (id: ${savedIssue?.id}, triage: ${triageEnqueued})`
  );

  return {
    status: "processed",
    repoId: repo.id,
    issueId: savedIssue?.id,
    githubIssueNumber,
    action: payload.action,
    triageEnqueued,
  };
}
