import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { startRepositoryIngestionWorkflow } from "@/lib/temporal";

export const dynamic = "force-dynamic";

/**
 * Dispatches the RepositoryIngestionWorkflow to Temporal and updates repo state to pending.
 */
export async function dispatchRepoIngestion({
  repoId,
  orgId,
  userId,
}: {
  repoId: string;
  orgId: string;
  userId?: string | null;
}): Promise<{ success: boolean; repoId: string; workflowId: string; status: string }> {
  // 1. Fetch repo
  const [repo] = await db
    .select({
      id: repos.id,
      orgId: repos.orgId,
      fullName: repos.fullName,
      defaultBranch: repos.defaultBranch,
      isActive: repos.isActive,
    })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);

  if (!repo) {
    throw new Error("Repository not found in organization");
  }

  // 2. Mark repo ingestion status as pending
  await db
    .update(repos)
    .set({
      ingestionStatus: "pending",
      ingestionError: null,
      updatedAt: new Date(),
    })
    .where(eq(repos.id, repoId));

  // 3. Resolve GitHub installation ID
  const [org] = await db
    .select({ githubInstallationId: orgs.githubInstallationId })
    .from(orgs)
    .where(eq(orgs.id, orgId))
    .limit(1);

  const installationId = org?.githubInstallationId ? parseInt(org.githubInstallationId, 10) : null;

  // 4. Dispatch RepositoryIngestionWorkflow to Temporal cluster
  const handle = await startRepositoryIngestionWorkflow({
    repoId: repo.id,
    orgId: repo.orgId,
    repoFullName: repo.fullName,
    defaultBranch: repo.defaultBranch || "main",
    installationId,
    triggeredByUserId: userId ?? null,
  });

  return {
    success: true,
    repoId: repo.id,
    workflowId: handle.workflowId,
    status: "pending",
  };
}

/**
 * POST /api/repos/:repoId/ingest
 *
 * Ingestion Trigger API (Task 172).
 * Triggers initial repository clone, chunking, and embedding ingestion.
 * Protected by withRole('maintainer') which allows owners and maintainers.
 */
export const POST = withRole("maintainer", async (_req: NextRequest, { user, orgId, params }) => {
  const resolvedParams = params ? await Promise.resolve(params) : {};
  const rawRepoId = resolvedParams?.repoId;
  const repoId = Array.isArray(rawRepoId) ? rawRepoId[0] : rawRepoId;

  if (!repoId || !isValidUuid(repoId)) {
    return NextResponse.json({ error: "Invalid repository identifier" }, { status: 400 });
  }

  try {
    const result = await dispatchRepoIngestion({
      repoId,
      orgId,
      userId: user.id,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Repository ingestion workflow dispatched",
        repoId: result.repoId,
        workflowId: result.workflowId,
        status: result.status,
      },
      { status: 202 }
    );
  } catch (error: any) {
    if (error?.message?.includes("not found")) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error(`[Repo Ingest API] Failed to trigger ingestion for repo ${repoId}:`, error);
    return NextResponse.json(
      { error: "Failed to dispatch repository ingestion workflow" },
      { status: 500 }
    );
  }
});
