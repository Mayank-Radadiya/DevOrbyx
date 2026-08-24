import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { startRepoIngestionWorkflow } from "@/lib/temporal";

export const dynamic = "force-dynamic";

/**
 * Safely extracts and validates the target repoId from route parameters.
 */
async function resolveTargetRepoId(params?: RouteParams): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.repoId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * POST /api/orgs/[orgId]/repos/[repoId]/index
 *
 * Kicks off a full repository re-index by starting the RepoIngestionWorkflow
 * on the Temporal ingestion queue. Protected with `withRole('maintainer')`.
 *
 * Execution flow:
 * 1. Validates caller authentication and organization role (>= maintainer).
 * 2. Resolves repoId from params and validates UUID format (400 if invalid).
 * 3. Verifies repository belongs to orgId and isActive = true (404 otherwise).
 * 4. Rejects duplicate triggers while an index run is already in flight (409).
 * 5. Starts the durable Temporal workflow (clears stale embeddings, clones,
 *    chunks, embeds code + docs) and returns its workflowId immediately.
 * 6. Clients poll repos.ingestion_status ('indexing' -> 'ready' | 'error').
 */
export const POST = withRole("maintainer", async (_req, { user, orgId, params }) => {
  const targetRepoId = await resolveTargetRepoId(params);
  if (!targetRepoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  // 1. Verify repository exists and belongs to the given organization and is active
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

  // 2. Prevent duplicate concurrent indexing runs
  if (existingRepo.ingestionStatus === "indexing") {
    return NextResponse.json(
      { error: "Repository indexing already in progress", workflowStatus: "indexing" },
      { status: 409 }
    );
  }

  // 3. Start the durable ingestion workflow
  try {
    const handle = await startRepoIngestionWorkflow({
      repoId: existingRepo.id,
      orgId,
      repoFullName: existingRepo.fullName,
      defaultBranch: existingRepo.defaultBranch || "main",
      triggeredByUserId: user.id,
    });

    return NextResponse.json(
      { workflowId: handle.workflowId, status: "indexing" },
      { status: 202 }
    );
  } catch (error: unknown) {
    const err = error as Error;
    console.error(`[Repo Index] Failed to start ingestion workflow: ${err.message}`);
    return NextResponse.json(
      { error: "Failed to start repository indexing workflow", details: err.message },
      { status: 500 }
    );
  }
});
