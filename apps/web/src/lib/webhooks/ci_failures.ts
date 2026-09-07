import { db } from "@/db";
import { ciFailures, repos } from "@/db";
import { eq } from "drizzle-orm";

/**
 * GitHub `check_run` webhook payload shape (subset needed for Task 185
 * CI-failure capture).
 */
export interface GitHubCheckRunPayload {
  action?: string;
  check_run?: {
    id?: number | string;
    name?: string;
    head_sha?: string;
    conclusion?: string | null;
    html_url?: string | null;
    check_suite?: {
      head_branch?: string | null;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  repository?: {
    id: number | string;
    full_name?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

/**
 * GitHub `workflow_run` webhook payload shape (subset needed for Task 185
 * CI-failure capture).
 */
export interface GitHubWorkflowRunPayload {
  action?: string;
  workflow_run?: {
    id?: number | string;
    name?: string;
    head_sha?: string;
    head_branch?: string | null;
    conclusion?: string | null;
    html_url?: string | null;
    [key: string]: unknown;
  };
  repository?: {
    id: number | string;
    full_name?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface CiFailureProcessingResult {
  status: "processed" | "ignored" | "error";
  reason?: string;
  repoId?: string;
  orgId?: string;
  externalRunId?: string;
}

async function lookupActiveRepo(githubRepoId: string) {
  try {
    const matchingRepos = await db
      .select()
      .from(repos)
      .where(eq(repos.githubRepoId, githubRepoId))
      .limit(1);
    return { repo: matchingRepos[0] ?? null, error: null as null };
  } catch (error) {
    console.error(`[CI Failures] Database error looking up repo ${githubRepoId}:`, error);
    return { repo: null, error: "Database error during repository lookup" };
  }
}

function inactiveResult(
  repo: { id: string; orgId: string; fullName: string },
  externalRunId: string
): CiFailureProcessingResult {
  console.log(
    `[CI Failures] Event ignored: Repository ${repo.fullName} is inactive (run ${externalRunId}).`
  );
  return {
    status: "ignored",
    reason: `Repository ${repo.fullName} is inactive`,
    repoId: repo.id,
    orgId: repo.orgId,
    externalRunId,
  };
}

/**
 * Task 185: Handles GitHub `check_run` webhook events.
 *
 * Only `completed` runs with a `failure` conclusion are persisted; everything
 * else is ignored. Inserts are idempotent via the unique external run id so
 * redelivered webhooks never create duplicate dashboard rows.
 */
export async function handleCheckRunEvent(
  payload: GitHubCheckRunPayload
): Promise<CiFailureProcessingResult> {
  const checkRun = payload?.check_run;
  if (
    !payload ||
    !checkRun ||
    checkRun.id === undefined ||
    checkRun.id === null ||
    !checkRun.head_sha ||
    !payload.repository ||
    payload.repository.id === undefined ||
    payload.repository.id === null
  ) {
    console.warn(
      "[CI Failures] Invalid check_run webhook payload: missing check run, SHA, or repository"
    );
    return {
      status: "ignored",
      reason: "Missing check_run information in webhook payload",
    };
  }

  if (payload.action !== "completed") {
    return {
      status: "ignored",
      reason: `check_run action "${payload.action}" is not completed`,
    };
  }

  if (checkRun.conclusion !== "failure") {
    return {
      status: "ignored",
      reason: `check_run conclusion "${checkRun.conclusion}" is not a failure`,
    };
  }

  const externalRunId = `check_run:${checkRun.id}`;
  const githubRepoId = String(payload.repository.id);

  const { repo, error } = await lookupActiveRepo(githubRepoId);
  if (error) {
    return { status: "error", reason: error };
  }
  if (!repo) {
    console.log(`[CI Failures] Event ignored: Repository ${githubRepoId} not connected.`);
    return {
      status: "ignored",
      reason: `Repository ${githubRepoId} is not connected to DevOrbit`,
      externalRunId,
    };
  }
  if (!repo.isActive) {
    return inactiveResult(repo, externalRunId);
  }

  try {
    await db
      .insert(ciFailures)
      .values({
        repoId: repo.id,
        externalRunId,
        eventType: "check_run",
        jobName: checkRun.name ?? null,
        commitSha: checkRun.head_sha,
        branchName: checkRun.check_suite?.head_branch ?? null,
        logUrl: checkRun.html_url ?? null,
        status: "unresolved",
      })
      .onConflictDoNothing({ target: ciFailures.externalRunId });
  } catch (insertError) {
    console.error(
      `[CI Failures] Failed to record check_run failure for repo ${repo.id}:`,
      insertError
    );
    return {
      status: "error",
      reason: "Failed to record CI failure entry",
      repoId: repo.id,
      orgId: repo.orgId,
      externalRunId,
    };
  }

  console.log(
    `[CI Failures] Recorded check_run failure ${externalRunId} for repo ${repo.fullName}`
  );

  return {
    status: "processed",
    repoId: repo.id,
    orgId: repo.orgId,
    externalRunId,
  };
}

/**
 * Task 185: Handles GitHub `workflow_run` webhook events.
 *
 * Only `completed` runs with a `failure` conclusion are persisted; everything
 * else is ignored. Inserts are idempotent via the unique external run id so
 * redelivered webhooks never create duplicate dashboard rows.
 */
export async function handleWorkflowRunEvent(
  payload: GitHubWorkflowRunPayload
): Promise<CiFailureProcessingResult> {
  const workflowRun = payload?.workflow_run;
  if (
    !payload ||
    !workflowRun ||
    workflowRun.id === undefined ||
    workflowRun.id === null ||
    !workflowRun.head_sha ||
    !payload.repository ||
    payload.repository.id === undefined ||
    payload.repository.id === null
  ) {
    console.warn(
      "[CI Failures] Invalid workflow_run webhook payload: missing workflow run, SHA, or repository"
    );
    return {
      status: "ignored",
      reason: "Missing workflow_run information in webhook payload",
    };
  }

  if (payload.action !== "completed") {
    return {
      status: "ignored",
      reason: `workflow_run action "${payload.action}" is not completed`,
    };
  }

  if (workflowRun.conclusion !== "failure") {
    return {
      status: "ignored",
      reason: `workflow_run conclusion "${workflowRun.conclusion}" is not a failure`,
    };
  }

  const externalRunId = `workflow_run:${workflowRun.id}`;
  const githubRepoId = String(payload.repository.id);

  const { repo, error } = await lookupActiveRepo(githubRepoId);
  if (error) {
    return { status: "error", reason: error };
  }
  if (!repo) {
    console.log(`[CI Failures] Event ignored: Repository ${githubRepoId} not connected.`);
    return {
      status: "ignored",
      reason: `Repository ${githubRepoId} is not connected to DevOrbit`,
      externalRunId,
    };
  }
  if (!repo.isActive) {
    return inactiveResult(repo, externalRunId);
  }

  try {
    await db
      .insert(ciFailures)
      .values({
        repoId: repo.id,
        externalRunId,
        eventType: "workflow_run",
        jobName: workflowRun.name ?? null,
        commitSha: workflowRun.head_sha,
        branchName: workflowRun.head_branch ?? null,
        logUrl: workflowRun.html_url ?? null,
        status: "unresolved",
      })
      .onConflictDoNothing({ target: ciFailures.externalRunId });
  } catch (insertError) {
    console.error(
      `[CI Failures] Failed to record workflow_run failure for repo ${repo.id}:`,
      insertError
    );
    return {
      status: "error",
      reason: "Failed to record CI failure entry",
      repoId: repo.id,
      orgId: repo.orgId,
      externalRunId,
    };
  }

  console.log(
    `[CI Failures] Recorded workflow_run failure ${externalRunId} for repo ${repo.fullName}`
  );

  return {
    status: "processed",
    repoId: repo.id,
    orgId: repo.orgId,
    externalRunId,
  };
}
