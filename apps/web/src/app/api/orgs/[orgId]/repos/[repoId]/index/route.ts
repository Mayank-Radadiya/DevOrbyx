import { NextResponse } from "next/server";
import { and, count, eq } from "drizzle-orm";
import { db, repos, codeEmbeddings } from "@/db";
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
 * GET /api/orgs/[orgId]/repos/[repoId]/index
 *
 * Fetches current repository vector indexing status, last sync timestamp,
 * and chunk counts. Protected with `withRole('viewer')`.
 */
export const GET = withRole("viewer", async (_req, { orgId, params }) => {
  const targetRepoId = await resolveTargetRepoId(params);
  if (!targetRepoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  const [existingRepo] = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
      defaultBranch: repos.defaultBranch,
      isActive: repos.isActive,
      ingestionStatus: repos.ingestionStatus,
      updatedAt: repos.updatedAt,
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

  let chunkCount = 0;
  try {
    const [countRow] = await db
      .select({ count: count(codeEmbeddings.id) })
      .from(codeEmbeddings)
      .where(eq(codeEmbeddings.repoId, targetRepoId));
    chunkCount = Number(countRow?.count || 0);
  } catch {
    chunkCount = 0;
  }

  const normalizedStatus =
    existingRepo.ingestionStatus === "ready"
      ? "synced"
      : existingRepo.ingestionStatus === "indexing"
        ? "indexing"
        : existingRepo.ingestionStatus === "error"
          ? "error"
          : "unindexed";

  return NextResponse.json({
    repoId: existingRepo.id,
    fullName: existingRepo.fullName,
    defaultBranch: existingRepo.defaultBranch,
    status: existingRepo.ingestionStatus,
    indexingStatus: normalizedStatus,
    lastSyncedAt: existingRepo.updatedAt.toISOString(),
    chunkCount,
  });
});

/**
 * POST /api/orgs/[orgId]/repos/[repoId]/index
 *
 * Kicks off a full repository re-index by starting the RepoIngestionWorkflow
 * on the Temporal ingestion queue. Protected with `withRole('maintainer')`.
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
