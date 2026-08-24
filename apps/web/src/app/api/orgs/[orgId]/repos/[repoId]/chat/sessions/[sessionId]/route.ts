import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { chatMessages, chatSessions, db, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

/**
 * Resolves and validates a route param (UUID fail-closed).
 */
function resolveUuidParam(
  params?: Record<string, string | string[] | undefined>,
  key: "repoId" | "sessionId" = "repoId"
): string | null {
  const raw = Array.isArray(params?.[key]) ? params?.[key]?.[0] : params?.[key];
  return raw && isValidUuid(raw) ? raw : null;
}

/**
 * Verifies the repository belongs to orgId and is active.
 * Returns the repo row or null (404 shape).
 */
async function findActiveRepoInOrg(repoId: string, orgId: string) {
  const [existingRepo] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, orgId), eq(repos.isActive, true)))
    .limit(1);
  return existingRepo ?? null;
}

/**
 * Fetches a session scoped to repoId AND caller userId. Cross-user access
 * returns the same 404 shape as a missing session.
 */
async function findOwnedSession(repoId: string, userId: string, sessionId: string) {
  const [session] = await db
    .select()
    .from(chatSessions)
    .where(
      and(
        eq(chatSessions.id, sessionId),
        eq(chatSessions.repoId, repoId),
        eq(chatSessions.userId, userId)
      )
    )
    .limit(1);
  return session ?? null;
}

/**
 * GET /api/orgs/[orgId]/repos/[repoId]/chat/sessions/[sessionId]
 *
 * Returns one owned session with its messages ordered createdAt ASC.
 */
export const GET = withRole("viewer", async (_req, { user, orgId, params }) => {
  const repoId = resolveUuidParam(params ?? {}, "repoId");
  const sessionId = resolveUuidParam(params ?? {}, "sessionId");
  if (!repoId || !sessionId) {
    return NextResponse.json({ error: "Invalid identifiers" }, { status: 400 });
  }

  const existingRepo = await findActiveRepoInOrg(repoId, orgId);
  if (!existingRepo) {
    return NextResponse.json(
      { error: "Repository not found or inactive in this organization" },
      { status: 404 }
    );
  }

  const session = await findOwnedSession(repoId, user.id, sessionId);
  if (!session) {
    return NextResponse.json({ error: "Chat session not found" }, { status: 404 });
  }

  const messages = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.sessionId, session.id))
    .orderBy(asc(chatMessages.createdAt));

  return NextResponse.json({ session, messages });
});

/**
 * DELETE /api/orgs/[orgId]/repos/[repoId]/chat/sessions/[sessionId]
 *
 * Deletes an owned session (messages cascade). Mirrors no-go-zones DELETE:
 * ownership join → 404 → delete → audit log → { success: true }.
 */
export const DELETE = withRole("viewer", async (_req, { user, orgId, params }) => {
  const repoId = resolveUuidParam(params ?? {}, "repoId");
  const sessionId = resolveUuidParam(params ?? {}, "sessionId");
  if (!repoId || !sessionId) {
    return NextResponse.json({ error: "Invalid identifiers" }, { status: 400 });
  }

  const existingRepo = await findActiveRepoInOrg(repoId, orgId);
  if (!existingRepo) {
    return NextResponse.json(
      { error: "Repository not found or inactive in this organization" },
      { status: 404 }
    );
  }

  const session = await findOwnedSession(repoId, user.id, sessionId);
  if (!session) {
    return NextResponse.json({ error: "Chat session not found" }, { status: 404 });
  }

  await db.delete(chatSessions).where(eq(chatSessions.id, session.id));

  await logAuditAction({
    orgId,
    actorId: user.id,
    action: "chat_session.deleted",
    targetType: "chat_session",
    targetId: session.id,
    metadata: { repoId, title: session.title },
  });

  return NextResponse.json({ success: true });
});
