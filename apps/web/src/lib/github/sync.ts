import { eq } from "drizzle-orm";
import { Octokit } from "@octokit/rest";
import { db, repos, type Repo } from "@/db";
import { getInstallationAccessToken } from "@/lib/github";

export interface AuthorizedRepository {
  id: number | string;
  name?: string;
  full_name: string;
  default_branch?: string;
  private?: boolean;
  [key: string]: unknown;
}

export interface SyncRepositoriesOptions {
  octokit?: Octokit;
  customAuthFn?: (args: { type: string }) => Promise<{ token: string; expiresAt: string }>;
}

export interface SyncRepositoriesResult {
  success: boolean;
  syncedCount: number;
  repos: Repo[];
  error?: string;
}

/**
 * Repository Synchronization Utility (Task 169)
 *
 * Synchronizes authorized GitHub repositories for an organization following a GitHub App installation.
 * 1. Generates an installation access token using the GitHub App private key and installation_id.
 * 2. Calls the GitHub REST API (GET /installation/repositories) to fetch all authorized repositories.
 * 3. Safely performs an UPSERT operation via Drizzle into the DevOrbit `repos` table, mapping
 *    `github_repo_id`, `name`, `full_name`, `default_branch`, and linking them to `org_id`.
 * 4. Handles partial uninstalls/re-installs gracefully by overwriting any existing mapping
 *    without unique constraint violations.
 *
 * @param installationId GitHub App installation ID
 * @param orgId DevOrbit organization UUID to associate the repositories with
 * @param options Optional custom Octokit instance or auth function (useful for tests)
 * @returns Structured result containing synced repository records
 */
export async function syncRepositories(
  installationId: string | number,
  orgId: string,
  options?: SyncRepositoriesOptions
): Promise<SyncRepositoriesResult> {
  const numericInstallationId =
    typeof installationId === "string" ? parseInt(installationId, 10) : installationId;

  if (Number.isNaN(numericInstallationId) || numericInstallationId <= 0) {
    throw new Error(`Invalid installationId: "${installationId}". Must be a positive integer.`);
  }

  if (!orgId || typeof orgId !== "string" || orgId.trim() === "") {
    throw new Error("Missing or invalid orgId parameter for repository synchronization.");
  }

  // 1. Resolve authenticated Octokit client
  let octokit: Octokit;
  if (options?.octokit) {
    octokit = options.octokit;
  } else {
    // Generate an installation access token using the GitHub App private key and installation_id
    const { token } = await getInstallationAccessToken(numericInstallationId, {
      customAuthFn: options?.customAuthFn,
    });
    octokit = new Octokit({ auth: token });
  }

  // 2. Fetch all authorized repositories via GitHub REST API (GET /installation/repositories)
  let authorizedRepos: AuthorizedRepository[] = [];
  try {
    if (typeof octokit.paginate === "function") {
      try {
        const paginated = await octokit.paginate("GET /installation/repositories", {
          per_page: 100,
        });
        authorizedRepos = Array.isArray(paginated)
          ? paginated
          : ((paginated as unknown as { repositories?: AuthorizedRepository[] })?.repositories ??
            []);
      } catch {
        // Fall back to direct request if paginate fails or is a custom mock
        const resp = await octokit.request("GET /installation/repositories", {
          per_page: 100,
        });
        authorizedRepos = Array.isArray(resp.data)
          ? resp.data
          : ((resp.data as { repositories?: AuthorizedRepository[] })?.repositories ?? []);
      }
    } else if (typeof octokit.request === "function") {
      const resp = await octokit.request("GET /installation/repositories", {
        per_page: 100,
      });
      authorizedRepos = Array.isArray(resp.data)
        ? resp.data
        : ((resp.data as { repositories?: AuthorizedRepository[] })?.repositories ?? []);
    } else if (octokit.rest?.apps?.listReposAccessibleToInstallation) {
      const resp = await octokit.rest.apps.listReposAccessibleToInstallation({
        per_page: 100,
      });
      authorizedRepos = Array.isArray(resp.data)
        ? resp.data
        : ((resp.data as { repositories?: AuthorizedRepository[] })?.repositories ?? []);
    }
  } catch (apiError) {
    const errorMsg =
      apiError instanceof Error ? apiError.message : "Failed to fetch repositories from GitHub";
    console.error(
      `[GitHub Repo Sync] GitHub API error for installation ${installationId}:`,
      apiError
    );
    return {
      success: false,
      syncedCount: 0,
      repos: [],
      error: errorMsg,
    };
  }

  // 3. Perform UPSERT operation into DevOrbit repos table via Drizzle
  const syncedRepos: Repo[] = [];

  for (const repo of authorizedRepos) {
    const githubRepoId = String(repo.id);
    const fullName = repo.full_name || repo.name || githubRepoId;
    const defaultBranch =
      typeof repo.default_branch === "string" && repo.default_branch.trim().length > 0
        ? repo.default_branch.trim()
        : "main";

    const isPrivate = repo.private !== false;

    const [upserted] = await db
      .insert(repos)
      .values({
        orgId,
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
        setWhere: eq(repos.orgId, orgId),
        set: {
          fullName,
          defaultBranch,
          isActive: true,
          isPrivate,
          ingestionStatus: "pending",
          updatedAt: new Date(),
        },
      })
      .returning();

    if (upserted) {
      syncedRepos.push(upserted);
    }
  }

  return {
    success: true,
    syncedCount: syncedRepos.length,
    repos: syncedRepos,
  };
}

export { syncRepositories as syncRepositoriesForInstallation };
