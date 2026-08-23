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

  const values = {
    maxFilesChanged: parsed.data.maxFilesChanged ?? null,
    maxLinesChanged: parsed.data.maxLinesChanged ?? null,
  };

  const [existing] = await db
    .select({ id: blastRadiusRules.id })
    .from(blastRadiusRules)
    .where(eq(blastRadiusRules.repoId, repoId))
    .limit(1);

  let rule;
  if (existing) {
    [rule] = await db
      .update(blastRadiusRules)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(blastRadiusRules.id, existing.id))
      .returning();
  } else {
    [rule] = await db
      .insert(blastRadiusRules)
      .values({ repoId, ...values, createdByUserId: user.id })
      .returning();
  }

  await logAuditAction({
    orgId,
    actorId: user.id,
    action: "blast_radius.updated",
    targetType: "repo_guardrail",
    targetId: repoId,
    metadata: { ...values },
  });

  return NextResponse.json({ rule });
});
