import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, orgs, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { getInstallationOctokit } from "@/lib/github";
import type { AvailableRepo } from "@/lib/validations/repo";

export const dynamic = "force-dynamic";

/**
 * Helper to fetch accessible repositories for a specific installation ID with pagination and fallback.
 */
async function fetchAccessibleRepos(installationId: string): Promise<
  Array<{
    id: number | string;
    full_name: string;
    default_branch?: string | null;
  }>
> {
  const octokit = getInstallationOctokit(installationId);

  try {
    const paginated = await octokit.paginate(octokit.rest.apps.listReposAccessibleToInstallation, {
      per_page: 100,
    });
    return Array.isArray(paginated)
      ? (paginated as Array<{
          id: number | string;
          full_name: string;
          default_branch?: string | null;
        }>)
      : (((
          paginated as unknown as {
            repositories?: Array<{
              id: number | string;
              full_name: string;
              default_branch?: string | null;
            }>;
          }
        )?.repositories ?? []) as Array<{
          id: number | string;
          full_name: string;
          default_branch?: string | null;
        }>);
  } catch (paginateError: unknown) {
    const pErr = paginateError as { status?: number };
    if (pErr?.status === 404 || pErr?.status === 401 || pErr?.status === 403) {
      throw paginateError;
    }
    // Fall back to direct request if paginate fails or custom handler is used
    if (typeof octokit.rest?.apps?.listReposAccessibleToInstallation === "function") {
      const directResp = await octokit.rest.apps.listReposAccessibleToInstallation({
        per_page: 100,
      });
      const respData = directResp?.data;
      return Array.isArray(respData)
        ? (respData as Array<{
            id: number | string;
            full_name: string;
            default_branch?: string | null;
          }>)
        : (((
            respData as unknown as {
              repositories?: Array<{
                id: number | string;
                full_name: string;
                default_branch?: string | null;
              }>;
            }
          )?.repositories ?? []) as Array<{
            id: number | string;
            full_name: string;
            default_branch?: string | null;
          }>);
    }
    throw paginateError;
  }
}

/**
 * GET /api/orgs/[orgId]/repos/available
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Queries GitHub for all repositories accessible to the organization's GitHub App installation.
 * Requires an existing installation binding. A missing or stale binding needs reconnection.
 */
export const GET = withRole("maintainer", async (_req: NextRequest, { orgId }) => {
  try {
    // 1. Load this organization's installation binding.
    const [org] = await db
      .select({
        id: orgs.id,
        githubInstallationId: orgs.githubInstallationId,
      })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    const storedInstallationId = org.githubInstallationId;
    const installationId = storedInstallationId?.trim();
    if (!storedInstallationId || !installationId) {
      return NextResponse.json(
        { error: "GitHub App not connected to this organization" },
        { status: 400 }
      );
    }

    // 2. Fetch repositories for the bound installation only.
    let accessibleRepos: Array<{
      id: number | string;
      full_name: string;
      default_branch?: string | null;
    }> = [];

    try {
      accessibleRepos = await fetchAccessibleRepos(installationId);
    } catch (fetchError: unknown) {
      const errStatus = (fetchError as { status?: number })?.status;
      if (errStatus === 404) {
        // Preserve any replacement linked concurrently while GitHub was queried.
        try {
          await db
            .update(orgs)
            .set({ githubInstallationId: null, updatedAt: new Date() })
            .where(and(eq(orgs.id, orgId), eq(orgs.githubInstallationId, storedInstallationId)));
        } catch (error) {
          console.error("Failed to clear stale GitHub App installation", error);
        }

        return NextResponse.json(
          {
            error: "GitHub App not connected to this organization",
            details: "GitHub App installation was not found or access was revoked",
          },
          { status: 400 }
        );
      }
      throw fetchError;
    }

    // 3. Exclude repositories already activated for this organization (server-side filter)
    const activeRepoRows = await db
      .select({ githubRepoId: repos.githubRepoId })
      .from(repos)
      .where(and(eq(repos.orgId, orgId), eq(repos.isActive, true)));
    const activeRepoIds = new Set(activeRepoRows.map((row) => String(row.githubRepoId)));

    // 4. Map to clean response format
    const availableRepos: AvailableRepo[] = accessibleRepos
      .filter((repo) => !activeRepoIds.has(String(repo.id)))
      .map((repo) => ({
        github_repo_id: repo.id,
        full_name: repo.full_name,
        default_branch: repo.default_branch || "main",
      }));

    return NextResponse.json(availableRepos, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number };
    const statusCode =
      typeof err?.status === "number" && err.status >= 400 && err.status < 600 ? err.status : 500;

    return NextResponse.json(
      {
        error: "Failed to fetch accessible repositories from GitHub",
        details: err?.message || "Internal server error",
      },
      { status: statusCode }
    );
  }
});
