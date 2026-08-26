import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, blastRadiusRules, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { upsertBlastRadiusSchema } from "@/lib/validations/repo-guardrails";

function resolveTargetRepoId(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Task 73 — Blast Radius rules. One rule row per repo (unique repo_id).
 * GET is viewer-readable; PUT (upsert) is Maintainer+.
 */
export const GET = withRole("viewer", async (_req, { orgId, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  if (!repoId) {
    return NextResponse.json({ error: "Invalid repository id" }, { status: 400 });
  }

  const [repo] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);
  if (!repo) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  const [rule] = await db
    .select()
    .from(blastRadiusRules)
    .where(eq(blastRadiusRules.repoId, repoId))
    .limit(1);

  return NextResponse.json({ rule: rule ?? null });
});

export const PUT = withRole("maintainer", async (req, { user, orgId, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  if (!repoId) {
    return NextResponse.json({ error: "Invalid repository id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = upsertBlastRadiusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const [repo] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);
  if (!repo) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  // Task 73: atomic upsert on the repo-unique row; partial semantics — only
  // keys present in the body are written (absent = unchanged, null = cleared).
  const updateSet: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.maxFilesChanged !== undefined) {
    updateSet.maxFilesChanged = parsed.data.maxFilesChanged;
  }
  if (parsed.data.maxLinesChanged !== undefined) {
    updateSet.maxLinesChanged = parsed.data.maxLinesChanged;
  }
  const insertValues = {
    repoId,
    maxFilesChanged: parsed.data.maxFilesChanged ?? null,
    maxLinesChanged: parsed.data.maxLinesChanged ?? null,
    createdByUserId: user.id,
  };

  const [rule] = await db
    .insert(blastRadiusRules)
    .values(insertValues)
    .onConflictDoUpdate({
      target: blastRadiusRules.repoId,
      set: updateSet,
    })
    .returning();

  await logAuditAction({
    orgId,
    actorId: user.id,
    action: "blast_radius.updated",
    targetType: "repo_guardrail",
    targetId: repoId,
    metadata: {
      maxFilesChanged: rule.maxFilesChanged,
      maxLinesChanged: rule.maxLinesChanged,
    },
  });

  return NextResponse.json({ rule });
});
