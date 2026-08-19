import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { enqueueRepoCleanupJob } from "@/lib/webhooks/installation";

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
 * DELETE /api/orgs/[orgId]/repos/[repoId]
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Deactivates (soft-deletes) a repository for the specified organization by setting `is_active = false`.
 * Queues the Task 146 disconnect cleanup job.
 *
 * Strict Cross-Tenant Isolation:
 * Explicitly matches `id == repoId AND org_id == orgId`, preventing any cross-tenant deletion attempts.
 */
export const DELETE = withRole("maintainer", async (_req: NextRequest, { orgId, params }) => {
  const targetRepoId = await resolveTargetRepoId(params);
  if (!targetRepoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  try {
    // 1. Verify repository exists and belongs to the given organization
    const [existingRepo] = await db
      .select({
        id: repos.id,
        orgId: repos.orgId,
        fullName: repos.fullName,
        isActive: repos.isActive,
      })
      .from(repos)
      .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!existingRepo) {
      return NextResponse.json(
        { error: "Repository not found in this organization" },
        { status: 404 }
      );
    }

    // 2. Soft-delete by setting isActive to false
    const [deactivatedRepo] = await db
      .update(repos)
      .set({
        isActive: false,
        updatedAt: new Date(),
      })
      .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .returning();

    // 3. Queue the Task 146 disconnect cleanup job
    await enqueueRepoCleanupJob(targetRepoId);

    return NextResponse.json(
      {
        success: true,
        message: "Repository deactivated successfully",
        repo: deactivatedRepo,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to deactivate repository",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
