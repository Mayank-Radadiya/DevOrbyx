import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { startGenerateDocsWorkflow } from "@/lib/temporal";

export const dynamic = "force-dynamic";

/**
 * Dispatches the GenerateDocsWorkflow to Temporal (Task 189).
 */
export async function dispatchRepoDocsGeneration({
  repoId,
  orgId,
  userId,
  model,
}: {
  repoId: string;
  orgId: string;
  userId?: string | null;
  model?: string | null;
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

  // 2. Dispatch GenerateDocsWorkflow to Temporal cluster
  const handle = await startGenerateDocsWorkflow({
    repoId: repo.id,
    orgId: repo.orgId,
    repoFullName: repo.fullName,
    defaultBranch: repo.defaultBranch || "main",
    triggeredByUserId: userId ?? null,
    model: model ?? null,
  });

  return {
    success: true,
    repoId: repo.id,
    workflowId: handle.workflowId,
    status: "pending",
  };
}

/**
 * POST /api/repos/:repoId/docs/generate
 *
 * Auto-documentation generator trigger API (Task 189).
 * Protected by withRole('maintainer') which allows owners and maintainers.
 */
export const POST = withRole("maintainer", async (req: NextRequest, { user, orgId, params }) => {
  const resolvedParams = params ? await Promise.resolve(params) : {};
  const rawRepoId = resolvedParams?.repoId;
  const repoId = Array.isArray(rawRepoId) ? rawRepoId[0] : rawRepoId;

  if (!repoId || !isValidUuid(repoId)) {
    return NextResponse.json({ error: "Invalid repository identifier" }, { status: 400 });
  }

  let model: string | null = null;
  try {
    const body = await req.json();
    if (body && typeof body.model === "string") {
      model = body.model;
    }
  } catch {
    // Body is optional
  }

  try {
    const result = await dispatchRepoDocsGeneration({
      repoId,
      orgId,
      userId: user.id,
      model,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Documentation generation workflow dispatched",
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
    console.error(
      `[Docs Generate API] Failed to trigger docs generation for repo ${repoId}:`,
      error
    );
    return NextResponse.json(
      { error: "Failed to dispatch documentation generation workflow" },
      { status: 500 }
    );
  }
});
