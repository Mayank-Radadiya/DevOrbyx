import { db, repos, runs } from "@/db";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import {
  startDependencyScanWorkflow,
  startDocsRefreshWorkflow,
  startIncrementalIngestionWorkflow,
  startRebaseWorkflow,
  startSecretScanWorkflow,
} from "@/lib/temporal";

/**
 * Task 190: pure heuristic deciding whether a push is a docs-drift
 * candidate. Exported for unit testing.
 *
 * Rules:
 * - Only default-branch pushes (ref matches heads/{defaultBranch}).
 * - At least one added/modified file with a code-ish extension.
 * - Docs-only change sets (only *.md / docs/**) return false — keeps the
 *   docs refresh loop from re-triggering on its own PRs.
 */
export function isDocsDriftCandidate(input: {
  ref: string;
  defaultBranch?: string;
  added: string[];
  modified: string[];
  removed: string[];
}): boolean {
  const branch = input.defaultBranch ?? "main";
  if (input.ref !== `refs/heads/${branch}`) return false;
  const changed = [...input.added, ...input.modified];
  if (changed.length === 0) return false;
  const CODEISH =
    /\.(ts|tsx|js|jsx|py|go|rs|java|rb|php|cs|swift|kt|vue|svelte|sql|graphql|proto|tf|yaml|yml|json)$/i;
  const DOCS_ONLY = /^(docs\/|.*\.mdx?$)/i;
  const codeish = changed.filter((f) => CODEISH.test(f));
  if (codeish.length === 0) return false;
  // Docs-only change set (e.g. our own docs PR merge) → no new drift.
  if (codeish.every((f) => DOCS_ONLY.test(f))) return false;
  return true;
}

export interface GitHubCommit {
  id?: string;
  tree_id?: string;
  distinct?: boolean;
  message?: string;
  timestamp?: string;
  url?: string;
  author?: {
    name?: string;
    email?: string;
    username?: string;
  };
  committer?: {
    name?: string;
    email?: string;
    username?: string;
  };
  added?: string[];
  removed?: string[];
  modified?: string[];
}

export interface GitHubPushPayload {
  ref?: string;
  before?: string;
  after?: string;
  created?: boolean;
  deleted?: boolean;
  forced?: boolean;
  base_ref?: string | null;
  compare?: string;
  commits?: GitHubCommit[];
  head_commit?: GitHubCommit | null;
  repository?: {
    id: number | string;
    node_id?: string;
    name?: string;
    full_name?: string;
    private?: boolean;
    default_branch?: string;
    [key: string]: unknown;
  };
  pusher?: {
    name?: string;
    email?: string;
  };
  sender?: {
    login?: string;
    id?: number;
    [key: string]: unknown;
  };
  installation?: {
    id: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface ExtractedFileChanges {
  addedFiles: string[];
  modifiedFiles: string[];
  removedFiles: string[];
  changedFiles: string[]; // Deduplicated added and modified files
}

export interface PushEventProcessingResult {
  status: "processed" | "ignored" | "error";
  reason?: string;
  repoId?: string;
  commitSha?: string;
  changedFiles?: string[];
  removedFiles?: string[];
  addedFiles?: string[];
  modifiedFiles?: string[];
}

/**
 * Extracts and deduplicates added, modified, and removed files across an array of commits.
 *
 * Rules:
 * 1. Commits are processed in chronological order.
 * 2. Added or modified files are recorded into `addedFiles` / `modifiedFiles`. If previously removed, they are removed from `removedFiles`.
 * 3. Removed files are recorded into `removedFiles`. If previously added or modified, they are removed from `addedFiles` / `modifiedFiles`.
 * 4. Ensures each list contains only unique entries.
 *
 * @param commits Array of commit objects containing added, modified, and removed file arrays
 * @returns Deduplicated `addedFiles`, `modifiedFiles`, `removedFiles`, and `changedFiles`
 */
export function extractFileChanges(
  commits?: Array<{ added?: string[]; modified?: string[]; removed?: string[] }> | null
): ExtractedFileChanges {
  if (!commits || !Array.isArray(commits) || commits.length === 0) {
    return { addedFiles: [], modifiedFiles: [], removedFiles: [], changedFiles: [] };
  }

  const addedSet = new Set<string>();
  const modifiedSet = new Set<string>();
  const removedSet = new Set<string>();

  for (const commit of commits) {
    if (commit.added && Array.isArray(commit.added)) {
      for (const file of commit.added) {
        if (typeof file === "string" && file.trim().length > 0) {
          const cleanFile = file.trim();
          removedSet.delete(cleanFile);
          if (!addedSet.has(cleanFile) && !modifiedSet.has(cleanFile)) {
            addedSet.add(cleanFile);
          }
        }
      }
    }

    if (commit.modified && Array.isArray(commit.modified)) {
      for (const file of commit.modified) {
        if (typeof file === "string" && file.trim().length > 0) {
          const cleanFile = file.trim();
          removedSet.delete(cleanFile);
          if (!addedSet.has(cleanFile)) {
            modifiedSet.add(cleanFile);
          }
        }
      }
    }

    if (commit.removed && Array.isArray(commit.removed)) {
      for (const file of commit.removed) {
        if (typeof file === "string" && file.trim().length > 0) {
          const cleanFile = file.trim();
          addedSet.delete(cleanFile);
          modifiedSet.delete(cleanFile);
          removedSet.add(cleanFile);
        }
      }
    }
  }

  const addedFiles = Array.from(addedSet);
  const modifiedFiles = Array.from(modifiedSet);
  const removedFiles = Array.from(removedSet);
  const changedFiles = Array.from(new Set([...addedFiles, ...modifiedFiles]));

  return {
    addedFiles,
    modifiedFiles,
    removedFiles,
    changedFiles,
  };
}

export interface EnqueueReindexJobOptions {
  repoId: string;
  repoFullName: string;
  commitSha: string;
  branch?: string;
  installationId?: number | null;
  addedFiles?: string[];
  modifiedFiles?: string[];
  removedFiles?: string[];
  changedFiles?: string[];
}

/**
 * Enqueues a background job via Temporal to incrementally re-index changed files for the Project Brain.
 */
export async function enqueueReindexJob(
  repoIdOrOptions: string | EnqueueReindexJobOptions,
  commitShaArg?: string,
  changedFilesArg?: string[],
  removedFilesArg?: string[],
  extraOptions?: {
    repoFullName?: string;
    branch?: string;
    installationId?: number | null;
    addedFiles?: string[];
    modifiedFiles?: string[];
  }
): Promise<void> {
  let repoId: string;
  let repoFullName: string;
  let commitSha: string;
  let branch = "main";
  let installationId: number | null = null;
  let addedFiles: string[] = [];
  let modifiedFiles: string[] = [];
  let removedFiles: string[] = [];

  if (typeof repoIdOrOptions === "object" && repoIdOrOptions !== null) {
    repoId = repoIdOrOptions.repoId;
    repoFullName = repoIdOrOptions.repoFullName;
    commitSha = repoIdOrOptions.commitSha;
    branch = repoIdOrOptions.branch || "main";
    installationId = repoIdOrOptions.installationId ?? null;
    addedFiles = repoIdOrOptions.addedFiles || [];
    modifiedFiles = repoIdOrOptions.modifiedFiles || [];
    removedFiles = repoIdOrOptions.removedFiles || [];
    if (addedFiles.length === 0 && modifiedFiles.length === 0 && repoIdOrOptions.changedFiles) {
      modifiedFiles = repoIdOrOptions.changedFiles;
    }
  } else {
    repoId = repoIdOrOptions;
    commitSha = commitShaArg || "HEAD";
    removedFiles = removedFilesArg || [];
    const changed = changedFilesArg || [];
    addedFiles = extraOptions?.addedFiles || [];
    modifiedFiles = extraOptions?.modifiedFiles || (addedFiles.length === 0 ? changed : []);
    repoFullName = extraOptions?.repoFullName || "";
    branch = extraOptions?.branch || "main";
    installationId = extraOptions?.installationId ?? null;
  }

  console.log(
    `[Reindex Job Enqueued] repoId=${repoId} commitSha=${commitSha} ` +
      `added=${addedFiles.length} modified=${modifiedFiles.length} removed=${removedFiles.length}`
  );

  try {
    await startIncrementalIngestionWorkflow({
      repoId,
      repoFullName,
      commitSha,
      branch,
      installationId,
      addedFiles,
      modifiedFiles,
      removedFiles,
    });
  } catch (error) {
    console.error(
      `[Reindex Job Error] Failed to start Temporal workflow for repo ${repoId}:`,
      error
    );
    if (process.env.NODE_ENV === "test") {
      return;
    }
    throw error;
  }
}

/**
 * Run statuses with a live AI branch that must follow base branch movement.
 * Task 183: executing, awaiting_approval, or pr_opened. human_takeover is
 * excluded — handed-off branches belong to the human (Task 143).
 */
export const REBASE_ELIGIBLE_RUN_STATUSES = [
  "executing",
  "awaiting_approval",
  "pr_opened",
] as const;

export interface ActiveRunBranch {
  runId: string;
  branchName: string;
  prNumber: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Finds active AI runs for a repo that have both a branch and an open PR.
 * Runs without a PR number (still executing, no PR yet) are skipped — there
 * is nothing for the update-branch API to update.
 */
export async function findActiveRunBranches(repoId: string): Promise<ActiveRunBranch[]> {
  const rows = await db
    .select({
      runId: runs.id,
      branchName: runs.branchName,
      prNumber: runs.prNumber,
    })
    .from(runs)
    .where(
      and(
        eq(runs.repoId, repoId),
        inArray(runs.status, [...REBASE_ELIGIBLE_RUN_STATUSES]),
        isNotNull(runs.branchName),
        isNotNull(runs.prNumber)
      )
    )
    .limit(50);

  return rows.flatMap((row) =>
    row.branchName && row.prNumber
      ? [{ runId: row.runId, branchName: row.branchName, prNumber: row.prNumber }]
      : []
  );
}

export interface DispatchAutoRebaseOptions {
  repoId: string;
  orgId: string;
  repoFullName: string;
  baseSha: string;
  installationId?: number | null;
}

export interface DispatchAutoRebaseResult {
  dispatched: number;
  skipped: number;
}

/**
 * Dispatches one RebaseWorkflow per active AI branch after the base branch
 * moved. Staggers starts with a short random jitter so N simultaneous
 * rebases do not trip GitHub secondary rate limits (Task 183 edge case).
 * Fail-safe: per-run failures are counted, never thrown.
 */
export async function dispatchAutoRebase({
  repoId,
  orgId,
  repoFullName,
  baseSha,
  installationId = null,
}: DispatchAutoRebaseOptions): Promise<DispatchAutoRebaseResult> {
  let branches: ActiveRunBranch[];
  try {
    branches = await findActiveRunBranches(repoId);
  } catch (error) {
    console.error(`[AutoRebase] Active branch lookup failed for repo ${repoId}:`, error);
    return { dispatched: 0, skipped: 0 };
  }

  if (branches.length === 0) {
    return { dispatched: 0, skipped: 0 };
  }

  console.log(
    `[AutoRebase] Base moved for ${repoFullName}@${baseSha.slice(0, 12)} — rebasing ${branches.length} active branch(es)`
  );

  let dispatched = 0;
  let skipped = 0;
  for (let index = 0; index < branches.length; index++) {
    const branch = branches[index];
    if (index > 0) {
      await sleep(150 + Math.random() * 500);
    }
    try {
      await startRebaseWorkflow({
        runId: branch.runId,
        repoId,
        orgId,
        repoFullName,
        branchName: branch.branchName,
        prNumber: branch.prNumber,
        baseSha,
        installationId,
        staggerIndex: index,
      });
      dispatched++;
    } catch (error) {
      console.error(
        `[AutoRebase] Dispatch failed for run ${branch.runId} (${branch.branchName}):`,
        error
      );
      skipped++;
    }
  }

  return { dispatched, skipped };
}

/**
 * Handles incoming GitHub `push` webhook events.
 *
 * Workflow:
 * 1. Validates repository presence and payload structure.
 * 2. Queries DB for repo by `github_repo_id` - aborts if not found or `is_active` is false.
 * 3. Synchronizes `default_branch` in DB if the organization renamed their default branch.
 * 4. Filters push ref to strictly match the default branch (`refs/heads/${default_branch}`) - aborts on feature branches.
 * 5. Extracts and deduplicates changed and removed files across `payload.commits`.
 * 6. Enqueues background re-indexing job via `enqueueReindexJob`.
 *
 * @param payload GitHub push event payload
 * @returns Structured result object with processing status and extracted file metadata
 */
export async function handlePushEvent(
  payload: GitHubPushPayload
): Promise<PushEventProcessingResult> {
  if (
    !payload ||
    !payload.repository ||
    payload.repository.id === undefined ||
    payload.repository.id === null
  ) {
    console.warn("Invalid push webhook payload: missing repository object or ID");
    return {
      status: "ignored",
      reason: "Missing repository information in push payload",
    };
  }

  const githubRepoId = String(payload.repository.id);
  const payloadDefaultBranch = payload.repository.default_branch?.trim();

  // 1. Repo Validation: Query DB to confirm DevOrbit has activated this repository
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
    console.log(`Push event ignored: Repository ${githubRepoId} not found in database.`);
    return {
      status: "ignored",
      reason: `Repository ${githubRepoId} is not connected to DevOrbit`,
    };
  }

  if (!repo.isActive) {
    console.log(`Push event ignored: Repository ${repo.fullName} (${githubRepoId}) is inactive.`);
    return {
      status: "ignored",
      reason: `Repository ${repo.fullName} is inactive`,
      repoId: repo.id,
    };
  }

  // 2. Branch Filter: Strictly index pushes to the default branch.
  // Checked BEFORE any default-branch sync so a push to a feature branch can
  // never mutate repos.defaultBranch (Task 50: sync only when the push target
  // actually matches the current default branch).
  const targetDefaultBranchRef = `refs/heads/${repo.defaultBranch}`;
  if (payload.ref !== targetDefaultBranchRef) {
    console.log(
      `Push event ignored: Push ref "${payload.ref}" is not the default branch "${targetDefaultBranchRef}".`
    );
    return {
      status: "ignored",
      reason: `Push to non-default branch (${payload.ref}) ignored. Only ${targetDefaultBranchRef} is indexed.`,
      repoId: repo.id,
    };
  }

  // 3. Default Branch Sync: Update database if GitHub default branch was renamed.
  // Only reachable when payload.ref matched the stored default branch above.
  let currentDefaultBranch = repo.defaultBranch;
  if (payloadDefaultBranch && payloadDefaultBranch !== repo.defaultBranch) {
    try {
      await db
        .update(repos)
        .set({
          defaultBranch: payloadDefaultBranch,
          updatedAt: new Date(),
        })
        .where(eq(repos.id, repo.id));

      console.log(
        `Updated default branch for repo ${repo.fullName} (${repo.id}): ${repo.defaultBranch} -> ${payloadDefaultBranch}`
      );
      currentDefaultBranch = payloadDefaultBranch;
    } catch (error) {
      console.error(`Failed to update default branch for repo ${repo.id}:`, error);
      // Non-fatal, fallback to payloadDefaultBranch
      currentDefaultBranch = payloadDefaultBranch;
    }
  }

  // 4. Commits Check: Empty commits (tag pushes, branch creation, force push pointer move)
  if (!payload.commits || payload.commits.length === 0) {
    console.log(`Push event ignored: No commits found in payload for repo ${repo.fullName}.`);
    return {
      status: "ignored",
      reason: "No commits in push payload",
      repoId: repo.id,
    };
  }

  // 5. Extract File Changes
  const { addedFiles, modifiedFiles, removedFiles, changedFiles } = extractFileChanges(
    payload.commits
  );

  if (addedFiles.length === 0 && modifiedFiles.length === 0 && removedFiles.length === 0) {
    console.log(`Push event: No file changes extracted for repo ${repo.fullName}.`);
    return {
      status: "ignored",
      reason: "No file additions, modifications, or deletions in commits",
      repoId: repo.id,
      changedFiles: [],
      removedFiles: [],
      addedFiles: [],
      modifiedFiles: [],
    };
  }

  const commitSha = payload.after || payload.head_commit?.id || "HEAD";
  const installationId = payload.installation?.id ?? null;

  // 6. Enqueue Re-indexing Job
  try {
    await enqueueReindexJob({
      repoId: repo.id,
      repoFullName: repo.fullName,
      commitSha,
      branch: currentDefaultBranch,
      installationId,
      addedFiles,
      modifiedFiles,
      removedFiles,
      changedFiles,
    });
  } catch (error) {
    console.error(`Failed to enqueue reindex job for repo ${repo.id}:`, error);
    return {
      status: "error",
      reason: "Failed to enqueue reindex job",
      repoId: repo.id,
    };
  }

  // 7. Secret Scan: detect leaked credentials in the pushed commit (Task 130).
  try {
    await startSecretScanWorkflow({
      repoId: repo.id,
      orgId: repo.orgId,
      repoFullName: repo.fullName,
      commitSha,
      installationId,
    });
  } catch (error) {
    // Fail-safe: a secret-scan dispatch failure must not fail the push event.
    console.error(`Failed to start secret scan workflow for repo ${repo.id}:`, error);
  }

  // 8. Dependency Scan (SCA): detect CVEs if lockfiles were added or modified (Task 131).
  const allTouched = [...addedFiles, ...modifiedFiles, ...removedFiles];
  const touchesLockfiles = allTouched.some((f) => {
    const base = f.split("/").pop()?.toLowerCase() || "";
    return (
      base === "package-lock.json" ||
      base === "yarn.lock" ||
      base === "pnpm-lock.yaml" ||
      base === "pipfile.lock" ||
      base === "poetry.lock" ||
      base === "cargo.lock" ||
      base === "go.sum" ||
      (base.includes("requirements") && base.endsWith(".txt"))
    );
  });

  if (touchesLockfiles) {
    try {
      await startDependencyScanWorkflow({
        repoId: repo.id,
        orgId: repo.orgId,
        commitSha,
      });
    } catch (error) {
      console.error(`Failed to start dependency scan workflow for repo ${repo.id}:`, error);
    }
  }

  // 9. Auto-Rebase (Task 183): base branch moved — bring active AI branches
  // up to date. Fail-safe: dispatch failures must not fail the push event.
  try {
    await dispatchAutoRebase({
      repoId: repo.id,
      orgId: repo.orgId,
      repoFullName: repo.fullName,
      baseSha: commitSha,
      installationId,
    });
  } catch (error) {
    console.error(`Failed to dispatch auto-rebase for repo ${repo.id}:`, error);
  }

  // 10. Docs Drift Refresh (Task 190): code-ish changes on the default
  // branch may have drifted project docs — refresh them via PR.
  // Fail-safe: dispatch failures must not fail the push event.
  if (
    isDocsDriftCandidate({
      ref: payload.ref ?? `refs/heads/${currentDefaultBranch}`,
      defaultBranch: currentDefaultBranch,
      added: addedFiles,
      modified: modifiedFiles,
      removed: removedFiles,
    })
  ) {
    try {
      await startDocsRefreshWorkflow({
        repoId: repo.id,
        orgId: repo.orgId,
        repoFullName: repo.fullName,
        commitSha,
        branch: currentDefaultBranch,
        installationId,
        affectedFiles: changedFiles,
      });
    } catch (error) {
      console.error(`Failed to start docs refresh workflow for repo ${repo.id}:`, error);
    }
  }

  return {
    status: "processed",
    repoId: repo.id,
    commitSha,
    changedFiles,
    removedFiles,
    addedFiles,
    modifiedFiles,
  };
}
