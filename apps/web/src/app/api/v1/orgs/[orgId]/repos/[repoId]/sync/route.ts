import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos } from "@/db";
import { withApiKey } from "@/lib/api-auth";
import { isValidUuid } from "@/lib/rbac";
import { startRepoIngestionWorkflow } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

/**
 * Safely extracts and validates the target repoId from route parameters.
 */
async function resolveTargetRepoId(
  params?: Record<string, string | string[] | undefined>
): Promise<string | null> {
  if (!params) return null;
  const rawId = params.repoId || params.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * POST /api/v1/orgs/[orgId]/repos/[repoId]/sync
 *
 * Public REST API: programmatically triggers a background repository
 * analysis/sync (RepoIngestionWorkflow). Machine-to-machine only — secured
 * exclusively by an Organization API Key with the `write:repos` scope.
 *
 * Actions performed by API keys are attributed to "API Key: [name]" in the
 * audit log, never to a specific human user.
 */
export const POST = withApiKey(
  "write:repos",
  async (_req: NextRequest, { orgId, apiKey, params }) => {
    const targetRepoId = await resolveTargetRepoId(params);
    if (!targetRepoId) {
      return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
    }

    // Verify repository belongs to the key's org and is active
    const [existingRepo] = await db
      .select({
        id: repos.id,
        fullName: repos.fullName,
        defaultBranch: repos.defaultBranch,
        isActive: repos.isActive,
        ingestionStatus: repos.ingestionStatus,
      })
      .from(repos)
      .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!existingRepo || !existingRepo.isActive) {
      return NextResponse.json(
        { error: "Repository not found or inactive in this organization" },
        { status: 404 }
      );
    }

    // Prevent duplicate concurrent indexing runs
    if (existingRepo.ingestionStatus === "indexing") {
      return NextResponse.json(
        { error: "Repository indexing already in progress", workflowStatus: "indexing" },
        { status: 409 }
      );
    }

    try {
      const handle = await startRepoIngestionWorkflow({
        repoId: existingRepo.id,
        orgId,
        repoFullName: existingRepo.fullName,
        defaultBranch: existingRepo.defaultBranch || "main",
        triggeredByUserId: null,
      });

      await logAuditAction({
        orgId,
        actorId: null,
        action: "repo.sync_triggered",
        targetType: "repo",
        targetId: existingRepo.id,
        metadata: {
          actorType: "api_key",
          actorLabel: `API Key: ${apiKey.name}`,
          apiKeyId: apiKey.id,
        },
      });

      return NextResponse.json(
        { workflowId: handle.workflowId, status: "indexing" },
        { status: 202 }
      );
    } catch {
      return NextResponse.json(
        { error: "Failed to start repository sync workflow" },
        { status: 500 }
      );
    }
  }
);
