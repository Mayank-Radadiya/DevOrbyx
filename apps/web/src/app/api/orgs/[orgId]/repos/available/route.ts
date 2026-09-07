import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, orgs, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { getInstallationOctokit } from "@/lib/github";
import type { AvailableRepo } from "@/lib/validations/repo";

export const dynamic = "force-dynamic";

/**
 * GET /api/orgs/[orgId]/repos/available
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Queries GitHub for all repositories accessible to the organization's GitHub App installation.
 *
 * Flow:
 * 1. Checks `orgs.github_installation_id`. If null or empty, returns 400 Bad Request.
 * 2. Initializes authenticated Octokit client for the target installation ID.
 * 3. Uses Octokit's built-in paginator to fetch all pages of accessible repositories.
 * 4. Filters out repositories already activated for this organization.
 * 5. Maps and returns a sanitized JSON array of available repositories.
 */
export const GET = withRole("maintainer", async (_req: NextRequest, { orgId }) => {
  try {
    // 1. Query organization to get github_installation_id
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

    if (!org.githubInstallationId || org.githubInstallationId.trim() === "") {
      return NextResponse.json(
        { error: "GitHub App not connected to this organization" },
        { status: 400 }
      );
    }

    // 2. Instantiate Octokit for the installation
    const octokit = getInstallationOctokit(org.githubInstallationId);

    // 3. Fetch accessible repositories with automatic pagination handling
    const accessibleRepos = await octokit.paginate(
      octokit.rest.apps.listReposAccessibleToInstallation,
      { per_page: 100 }
    );

    // 4. Exclude repositories already activated for this organization (server-side filter)
    // No row limit: capping this set would leak already-active repos as "available".
    const activeRepoRows = await db
      .select({ githubRepoId: repos.githubRepoId })
      .from(repos)
      .where(and(eq(repos.orgId, orgId), eq(repos.isActive, true)));
    const activeRepoIds = new Set(activeRepoRows.map((row) => String(row.githubRepoId)));

    // 5. Map to clean response format
    const availableRepos: AvailableRepo[] = (
      accessibleRepos as Array<{
        id: number | string;
        full_name: string;
        default_branch?: string | null;
      }>
    )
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
