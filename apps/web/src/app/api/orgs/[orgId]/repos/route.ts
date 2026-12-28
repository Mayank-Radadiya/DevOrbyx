import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db, repos, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { getInstallationOctokit } from "@/lib/github";
import { activateRepoSchema } from "@/lib/validations/repo";
import { getPlanLimits } from "@/lib/billing/plans";
import { syncActiveReposCount } from "@/lib/billing/usage";

export const dynamic = "force-dynamic";

/**
 * POST /api/orgs/[orgId]/repos
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Activates a GitHub repository into the DevOrbit database for ingestion.
 *
 * Security & Access Verification:
 * Validates server-side against the organization's GitHub App installation to ensure
 * client-supplied repository IDs cannot activate arbitrary/unauthorized repositories.
 *
 * Handles upsert conflicts:
 * If a repository was previously deactivated, re-activating it updates its
 * `is_active` to true and resets `ingestion_status` to 'pending' instead of throwing
 * a unique constraint violation on `github_repo_id`.
 */
export const POST = withRole("maintainer", async (req: NextRequest, { user, orgId }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = activateRepoSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const {
    github_repo_id,
    githubRepoId,
    full_name,
    fullName,
    default_branch,
    defaultBranch,
    test_command,
    testCommand,
    lint_command,
    lintCommand,
  } = parseResult.data;

  const targetGithubRepoId = String(github_repo_id ?? githubRepoId).trim();
  const requestedFullName = (full_name ?? fullName)!.trim();
  const targetDefaultBranch = (default_branch ?? defaultBranch ?? "main").trim();
  const targetTestCommand = test_command ?? testCommand ?? null;
  const targetLintCommand = lint_command ?? lintCommand ?? null;

  try {
    // 1. Verify target organization exists and has a linked GitHub App installation
    const [targetOrg] = await db
      .select({
        id: orgs.id,
        plan: orgs.plan,
        githubInstallationId: orgs.githubInstallationId,
      })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);

    if (!targetOrg) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    if (!targetOrg.githubInstallationId || targetOrg.githubInstallationId.trim() === "") {
      return NextResponse.json(
        { error: "GitHub App not connected to this organization" },
        { status: 400 }
      );
    }

    // 2. Server-side access verification: Confirm the installation actually has access to this repo
    const octokit = getInstallationOctokit(targetOrg.githubInstallationId);
    const accessibleRepos = await octokit.paginate(
      octokit.rest.apps.listReposAccessibleToInstallation,
      { per_page: 100 }
    );

    const accessibleRepo = accessibleRepos.find(
      (repo) =>
        String(repo.id) === targetGithubRepoId &&
        repo.full_name.toLowerCase() === requestedFullName.toLowerCase()
    );

    if (!accessibleRepo) {
      return NextResponse.json(
        {
          error:
            "Forbidden: Repository is not accessible to this organization's GitHub App installation",
        },
        { status: 403 }
      );
    }

    const targetFullName = accessibleRepo.full_name;
    const isPrivate =
      accessibleRepo.private !== false ||
      (accessibleRepo.visibility !== undefined && accessibleRepo.visibility !== "public");

    // 2.5. Cross-org guard: github_repo_id is globally unique — a row owned by a
    // different org must never be overwritten via upsert (would steal the repo).
    const [foreignRepo] = await db
      .select({ id: repos.id, orgId: repos.orgId })
      .from(repos)
      .where(eq(repos.githubRepoId, targetGithubRepoId))
      .limit(1);

    if (foreignRepo && foreignRepo.orgId !== orgId) {
      return NextResponse.json(
        {
          error: "Conflict: Repository is already connected to a different organization",
        },
        { status: 409 }
      );
    }

    // 3. Plan Enforcement: Check if organization has reached maxRepos limit
    const [existingRepo] = await db
      .select({ id: repos.id, isActive: repos.isActive })
      .from(repos)
      .where(and(eq(repos.githubRepoId, targetGithubRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    const isAlreadyActive = existingRepo?.isActive === true;
    if (!isAlreadyActive) {
      const activeReposList = await db
        .select({ id: repos.id })
        .from(repos)
        .where(and(eq(repos.orgId, orgId), eq(repos.isActive, true)));

      const activeCount = activeReposList.length;
      const planLimits = getPlanLimits(targetOrg.plan);

      if (activeCount >= planLimits.maxRepos) {
        return NextResponse.json(
          {
            error:
              "Repository limit reached for your plan. Please upgrade to connect more repositories.",
            code: "USAGE_LIMIT_EXCEEDED",
            metric: "active_repos",
            limit: planLimits.maxRepos,
            currentUsage: activeCount,
            plan: targetOrg.plan || "free",
          },
          { status: 402 }
        );
      }
    }

    // 4. Upsert repository record into database
    const [activatedRepo] = await db
      .insert(repos)
      .values({
        orgId,
        githubRepoId: targetGithubRepoId,
        fullName: targetFullName,
        defaultBranch: targetDefaultBranch,
        isActive: true,
        isPrivate,
        ingestionStatus: "pending",
        testCommand: targetTestCommand,
        lintCommand: targetLintCommand,
      })
      .onConflictDoUpdate({
        target: repos.githubRepoId,
        // Keep the tenant check in the upsert for concurrent activations.
        setWhere: eq(repos.orgId, orgId),
        set: {
          fullName: targetFullName,
          defaultBranch: targetDefaultBranch,
          isActive: true,
          ...(isPrivate ? { isPrivate: true } : {}),
          ingestionStatus: "pending",
          ...(targetTestCommand !== undefined ? { testCommand: targetTestCommand } : {}),
          ...(targetLintCommand !== undefined ? { lintCommand: targetLintCommand } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();

    if (!activatedRepo) {
      return NextResponse.json(
        { error: "Conflict: Repository is already connected to a different organization" },
        { status: 409 }
      );
    }

    // 5. Update org_usage active_repos count
    await syncActiveReposCount(orgId);

    // 6. Record audit log
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "repo.activated",
      targetType: "repo",
      targetId: activatedRepo.id,
      metadata: {
        fullName: targetFullName,
        githubRepoId: targetGithubRepoId,
        defaultBranch: targetDefaultBranch,
      },
    });

    return NextResponse.json(activatedRepo, { status: 201 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to activate repository",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * GET /api/orgs/[orgId]/repos
 *
 * Protected with `withRole('viewer')` (accessible to any member: viewer, contributor, maintainer, owner).
 * Lists all currently active repositories for the given organization.
 */
export const GET = withRole("viewer", async (_req: NextRequest, { orgId }) => {
  try {
    const activeRepos = await db
      .select()
      .from(repos)
      .where(and(eq(repos.orgId, orgId), eq(repos.isActive, true)))
      .orderBy(desc(repos.createdAt));

    return NextResponse.json(activeRepos, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve organization repositories",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
