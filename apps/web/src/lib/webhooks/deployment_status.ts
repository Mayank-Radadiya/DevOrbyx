import { db } from "@/db";
import { deployments, repos } from "@/db";
import { eq } from "drizzle-orm";

/**
 * GitHub `deployment_status` webhook payload shape (subset needed for DORA
 * deployment-frequency capture, Task 133).
 */
export interface GitHubDeploymentStatusEventDeployment {
  id?: number | string;
  sha?: string;
  ref?: string;
  task?: string;
  environment?: string;
  [key: string]: unknown;
}

export interface GitHubDeploymentStatusEventStatus {
  id?: number | string;
  state?: string;
  environment?: string;
  created_at?: string;
  updated_at?: string;
  target_url?: string | null;
  [key: string]: unknown;
}

export interface GitHubDeploymentStatusPayload {
  action?: string;
  deployment?: GitHubDeploymentStatusEventDeployment;
  deployment_status?: GitHubDeploymentStatusEventStatus;
  repository?: {
    id: number | string;
    node_id?: string;
    name?: string;
    full_name?: string;
    private?: boolean;
    default_branch?: string;
    [key: string]: unknown;
  };
  installation?: {
    id: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface DeploymentStatusProcessingResult {
  status: "processed" | "ignored" | "error";
  reason?: string;
  repoId?: string;
  orgId?: string;
  environment?: string;
}

/**
 * Task 133: Handles GitHub `deployment_status` webhook events for DORA
 * Deployment Frequency.
 *
 * Only successful production deployments are recorded; everything else is
 * ignored. Inserts are idempotent via a unique (repo, environment, sha,
 * deployed_at) constraint so retried deliveries never double-count.
 */
export async function handleDeploymentStatusEvent(
  payload: GitHubDeploymentStatusPayload
): Promise<DeploymentStatusProcessingResult> {
  // 1. Payload validation
  if (
    !payload ||
    !payload.deployment ||
    !payload.deployment.sha ||
    !payload.deployment_status ||
    !payload.repository ||
    payload.repository.id === undefined ||
    payload.repository.id === null
  ) {
    console.warn(
      "[DORA Deployments] Invalid deployment_status webhook payload: missing deployment, status, SHA, or repository"
    );
    return {
      status: "ignored",
      reason: "Missing deployment_status information in webhook payload",
    };
  }

  // 2. Only successful deployments count toward deployment frequency
  const deploymentStatus = payload.deployment_status;
  if (deploymentStatus.state !== "success") {
    return {
      status: "ignored",
      reason: `Deployment status "${deploymentStatus.state}" does not affect deployment frequency`,
    };
  }

  // 3. Only production deployments count toward DORA metrics
  const environment = deploymentStatus.environment || payload.deployment.environment;
  if (!environment || environment !== "production") {
    console.log(
      `[DORA Deployments] Event ignored: environment "${environment}" is not production.`
    );
    return {
      status: "ignored",
      reason: `Environment "${environment}" does not affect deployment frequency`,
      environment,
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
    console.error(`[DORA Deployments] Database error looking up repo ${githubRepoId}:`, error);
    return {
      status: "error",
      reason: "Database error during repository lookup",
    };
  }

  if (!repo) {
    console.log(
      `[DORA Deployments] Event ignored: Repository ${githubRepoId} not found in database.`
    );
    return {
      status: "ignored",
      reason: `Repository ${githubRepoId} is not connected to DevOrbit`,
    };
  }

  if (!repo.isActive) {
    console.log(
      `[DORA Deployments] Event ignored: Repository ${repo.fullName} (${githubRepoId}) is inactive.`
    );
    return {
      status: "ignored",
      reason: `Repository ${repo.fullName} is inactive`,
      repoId: repo.id,
      orgId: repo.orgId,
      environment,
    };
  }

  // 5. Idempotent insert keyed on (repo, environment, commit, deployed_at)
  const deployedAtSource = deploymentStatus.created_at || deploymentStatus.updated_at;
  const deployedAt = deployedAtSource ? new Date(deployedAtSource) : new Date();

  try {
    await db
      .insert(deployments)
      .values({
        repoId: repo.id,
        environment,
        deployedAt,
        commitSha: payload.deployment.sha,
      })
      .onConflictDoNothing();
  } catch (error) {
    console.error(`[DORA Deployments] Failed to record deployment for repo ${repo.id}:`, error);
    return {
      status: "error",
      reason: "Failed to record deployment entry",
      repoId: repo.id,
      orgId: repo.orgId,
      environment,
    };
  }

  console.log(
    `[DORA Deployments] Recorded production deployment of ${payload.deployment.sha.slice(0, 8)} for repo ${repo.fullName}`
  );

  return {
    status: "processed",
    repoId: repo.id,
    orgId: repo.orgId,
    environment,
  };
}
