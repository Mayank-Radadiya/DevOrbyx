import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { chatSessions, db, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/**
 * Resolves and validates repoId from route params (UUID fail-closed).
 */
function resolveRepoId(params?: Record<string, string | string[] | undefined>): string | null {
  const rawId = Array.isArray(params?.repoId) ? params?.repoId?.[0] : params?.repoId;
  return rawId && isValidUuid(rawId) ? rawId : null;
}

/**
 * Verifies the repository belongs to orgId and is active.
 * Returns the repo row or null (404 shape).
 */
async function findActiveRepoInOrg(repoId: string, orgId: string) {
  const [existingRepo] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);
  return existingRepo ?? null;
}

/**
 * GET /api/orgs/[orgId]/repos/[repoId]/chat/sessions
 *
 * Lists the caller's chat sessions for this repo, most recently active first.
 * Sessions are always scoped to both repoId AND userId — cross-user access
 * is indistinguishable from missing (404).
 */
export const GET = withRole("viewer", async (_req, { user, orgId, params }) => {
  const repoId = resolveRepoId(params);
  if (!repoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  const existingRepo = await findActiveRepoInOrg(repoId, orgId);
  if (!existingRepo) {
    return NextResponse.json(
      { error: "Repository not found or inactive in this organization" },
      { status: 404 }
    );
  }

  const sessions = await db
    .select()
    .from(chatSessions)
    .where(and(eq(chatSessions.repoId, repoId), eq(chatSessions.userId, user.id)))
    .orderBy(desc(chatSessions.updatedAt));

  return NextResponse.json({ sessions });
});

/**
 * POST /api/orgs/[orgId]/repos/[repoId]/chat/sessions
 *
 * Creates a new chat session owned by the caller for this repo.
 */
export const POST = withRole("viewer", async (_req, { user, orgId, params }) => {
  const repoId = resolveRepoId(params);
  if (!repoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  const existingRepo = await findActiveRepoInOrg(repoId, orgId);
  if (!existingRepo) {
    return NextResponse.json(
      { error: "Repository not found or inactive in this organization" },
      { status: 404 }
    );
  }

  const [session] = await db.insert(chatSessions).values({ repoId, userId: user.id }).returning();

  return NextResponse.json({ session }, { status: 201 });
});
