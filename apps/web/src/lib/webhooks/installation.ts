import { db } from "@/db";
import { orgs, repos } from "@/db";
import { eq, and } from "drizzle-orm";
import { startRepoDisconnectCleanupWorkflow } from "@/lib/temporal";

export interface GitHubInstallationRepoItem {
  id: number | string;
  node_id?: string;
  name?: string;
  full_name: string;
  private?: boolean;
  default_branch?: string;
  [key: string]: unknown;
}

export interface GitHubInstallationPayload {
  action: "created" | "deleted" | "suspend" | "unsuspend" | "added" | "removed" | string;
  installation?: {
    id: number | string;
    account?: {
      login?: string;
      id?: number;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  repositories?: GitHubInstallationRepoItem[];
  repositories_added?: GitHubInstallationRepoItem[];
  repositories_removed?: GitHubInstallationRepoItem[];
  repository?: {
    id: number | string;
    [key: string]: unknown;
  };
  sender?: {
    login?: string;
    id?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface InstallationEventProcessingResult {
  status: "processed" | "ignored" | "error";
  reason?: string;
  orgId?: string;
  action?: string;
  event?: string;
  deactivatedRepoCount?: number;
  addedRepoCount?: number;
  removedRepoCount?: number;
}

/**
 * Enqueues a cleanup job stub when an organization unlinks the GitHub App installation.
 * Note: Task 146 will implement full data retention and purging policies.
 *
 * @param orgId Database UUID of the organization
 */
export async function enqueueDisconnectCleanupJob(orgId: string): Promise<void> {
  console.log(`[Disconnect Cleanup Job Enqueued] orgId=${orgId}`);
}

/**
 * Enqueues a cleanup job when access to a specific repository is revoked or disconnected (Task 146).
 * Permanently deletes all associated embeddings, clone directories, and cancels active runs.
 *
 * @param repoId Database UUID of the repository
 */
export async function enqueueRepoCleanupJob(repoId: string): Promise<void> {
  console.log(`[Repo Cleanup Job Enqueued] repoId=${repoId}`);
  try {
    await startRepoDisconnectCleanupWorkflow({ repoId });
  } catch (error) {
    console.error(`Failed to start RepoDisconnectCleanupWorkflow for repo ${repoId}:`, error);
  }
}

/**
 * Handles incoming GitHub `installation` and `installation_repositories` webhook events.
 *
 * Workflows:
 * 1. Validates installation metadata in the webhook payload.
 * 2. Resolves the associated Organization in the database via `github_installation_id`.
 * 3. Handles `installation.deleted`:
 *    - Unlinks `github_installation_id` from the org record (`null`).
 *    - Deactivates all repositories belonging to the organization (`is_active = false`).
 *    - Enqueues disconnect cleanup signal.
 * 4. Handles `installation_repositories.added`:
 *    - Upserts added repositories with `is_active = true` and `ingestion_status = 'pending'`.
 * 5. Handles `installation_repositories.removed`:
 *    - Deactivates revoked repositories (`is_active = false`).
 *    - Enqueues repo-specific cleanup signals.
 *
 * @param payload GitHub installation webhook payload
 * @param event The event header ('installation' | 'installation_repositories')
 * @returns Structured processing result
 */
export async function handleInstallationEvent(
  payload: GitHubInstallationPayload,
  event: string = "installation"
): Promise<InstallationEventProcessingResult> {
  // 1. Validate payload and installation ID
  if (
    !payload ||
    !payload.installation ||
    payload.installation.id === undefined ||
    payload.installation.id === null
  ) {
    console.warn("Invalid installation webhook payload: missing installation object or ID");
    return {
      status: "ignored",
      reason: "Missing installation information in webhook payload",
    };
  }

  const installationId = String(payload.installation.id);
  const action = payload.action;

  // 2. Ignore installation creation (handled via OAuth redirect callback)
  if (event === "installation" && action === "created") {
    console.log(
      `Installation event ignored: installation.created for installation ${installationId} is handled via OAuth redirect.`
    );
    return {
      status: "ignored",
      reason: "Installation creation is handled via OAuth redirect flow",
      action: "created",
      event,
    };
  }

  // 3. Organization lookup
  let org;
  try {
    const matchingOrgs = await db
      .select()
      .from(orgs)
      .where(eq(orgs.githubInstallationId, installationId))
      .limit(1);

    org = matchingOrgs[0];
  } catch (error) {
    console.error(`Database error looking up org for installation ${installationId}:`, error);
    return {
      status: "error",
      reason: "Database error during organization lookup",
    };
  }

  if (!org) {
    console.log(
      `Installation event ignored: No organization found mapped to installation ${installationId}.`
    );
    return {
      status: "ignored",
      reason: `Organization with installation ID ${installationId} not found in database`,
      action,
      event,
    };
  }

  // 4. Handle installation.deleted (Full Uninstall)
  if (event === "installation" && action === "deleted") {
    try {
      // Unlink installation ID from organization
      await db
        .update(orgs)
        .set({
          githubInstallationId: null,
          updatedAt: new Date(),
        })
        .where(eq(orgs.id, org.id));

      // Deactivate all repositories belonging to this org.
      // Scoped to isActive=true so a redelivered deleted event enqueues each
      // repo's cleanup job exactly once (idempotent on redelivery).
      const deactivatedRepos = await db
        .update(repos)
        .set({
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(repos.orgId, org.id), eq(repos.isActive, true)))
        .returning();

      // Enqueue repo cleanup workflow for each affected repo (Task 146)
      for (const deactivatedRecord of deactivatedRepos) {
        await enqueueRepoCleanupJob(deactivatedRecord.id);
      }

      // Enqueue disconnect cleanup job
      await enqueueDisconnectCleanupJob(org.id);

      console.log(
        `Handled installation.deleted for org ${org.name} (${org.id}): unlinked installation ${installationId} and deactivated ${deactivatedRepos.length} repo(s).`
      );

      return {
        status: "processed",
        orgId: org.id,
        action: "deleted",
        event,
        deactivatedRepoCount: deactivatedRepos.length,
      };
    } catch (error) {
      console.error(`Database error handling installation.deleted for org ${org.id}:`, error);
      return {
        status: "error",
        reason: "Database error during installation deletion processing",
        orgId: org.id,
      };
    }
  }

  // 5. Handle installation_repositories.added (Repo Access Granted)
  if ((event === "installation_repositories" || event === "installation") && action === "added") {
    const reposAdded = payload.repositories_added || [];
    if (reposAdded.length === 0) {
      return {
        status: "ignored",
        reason: "No repositories listed in repositories_added array",
        orgId: org.id,
        action: "added",
        event,
      };
    }

    try {
      for (const repoItem of reposAdded) {
        const githubRepoId = String(repoItem.id);
        const fullName = repoItem.full_name;
        const defaultBranch =
          typeof repoItem.default_branch === "string" && repoItem.default_branch.trim().length > 0
            ? repoItem.default_branch.trim()
            : "main";

        // Cross-org guard: github_repo_id is globally unique — never steal a
        // row owned by another org via upsert.
        const [existing] = await db
          .select({ id: repos.id, orgId: repos.orgId, isActive: repos.isActive })
          .from(repos)
          .where(eq(repos.githubRepoId, githubRepoId))
          .limit(1);

        if (existing && existing.orgId !== org.id) {
          console.warn(
            `repositories_added skipped: repo ${fullName} (${githubRepoId}) already connected to another org.`
          );
          continue;
        }

        // Idempotent redelivery: already-active rows keep their ingestion
        // status — a redelivered added event must not flip ready → pending.
        if (existing && existing.isActive) {
          continue;
        }

        const isPrivate = repoItem.private !== false;

        await db
          .insert(repos)
          .values({
            orgId: org.id,
            githubRepoId,
            fullName,
            defaultBranch,
            isActive: true,
            isPrivate,
            ingestionStatus: "pending",
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: repos.githubRepoId,
            set: {
              orgId: org.id,
              fullName,
              defaultBranch,
              isActive: true,
              isPrivate,
              ingestionStatus: "pending",
              updatedAt: new Date(),
            },
          });
      }

      console.log(
        `Handled repositories_added for org ${org.name} (${org.id}): upserted ${reposAdded.length} repo(s).`
      );

      return {
        status: "processed",
        orgId: org.id,
        action: "added",
        event,
        addedRepoCount: reposAdded.length,
      };
    } catch (error) {
      console.error(`Database error handling repositories_added for org ${org.id}:`, error);
      return {
        status: "error",
        reason: "Database error during repository addition processing",
        orgId: org.id,
      };
    }
  }

  // 6. Handle installation_repositories.removed (Repo Access Revoked)
  if ((event === "installation_repositories" || event === "installation") && action === "removed") {
    const reposRemoved = payload.repositories_removed || [];
    if (reposRemoved.length === 0) {
      return {
        status: "ignored",
        reason: "No repositories listed in repositories_removed array",
        orgId: org.id,
        action: "removed",
        event,
      };
    }

    try {
      let totalDeactivated = 0;
      for (const repoItem of reposRemoved) {
        const githubRepoId = String(repoItem.id);

        const updated = await db
          .update(repos)
          .set({
            isActive: false,
            updatedAt: new Date(),
          })
          .where(and(eq(repos.githubRepoId, githubRepoId), eq(repos.orgId, org.id)))
          .returning();

        for (const deactivatedRecord of updated) {
          totalDeactivated += 1;
          await enqueueRepoCleanupJob(deactivatedRecord.id);
        }
      }

      console.log(
        `Handled repositories_removed for org ${org.name} (${org.id}): deactivated ${totalDeactivated} repo(s).`
      );

      return {
        status: "processed",
        orgId: org.id,
        action: "removed",
        event,
        removedRepoCount: totalDeactivated,
      };
    } catch (error) {
      console.error(`Database error handling repositories_removed for org ${org.id}:`, error);
      return {
        status: "error",
        reason: "Database error during repository removal processing",
        orgId: org.id,
      };
    }
  }

  return {
    status: "ignored",
    reason: `Unhandled action "${action}" for event "${event}"`,
    orgId: org.id,
    action,
    event,
  };
}
