import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db, noGoZones, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { createNoGoZoneSchema } from "@/lib/validations/repo-guardrails";

function resolveTargetRepoId(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && value ? value : null;
}

/**
 * Task 72 — No-Go Zones CRUD at repo scope.
 * GET: any org member lists zones. POST: Maintainer+ creates a zone.
 */
export const GET = withRole("viewer", async (_req: NextRequest, { orgId, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  if (!repoId) {
    return NextResponse.json({ error: "Missing repoId" }, { status: 400 });
  }

  const [repo] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);
  if (!repo) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  const zones = await db
    .select()
    .from(noGoZones)
    .where(eq(noGoZones.repoId, repoId))
    .orderBy(asc(noGoZones.createdAt));

  return NextResponse.json({ zones });
});

export const POST = withRole("maintainer", async (req: NextRequest, { user, orgId, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  if (!repoId) {
    return NextResponse.json({ error: "Missing repoId" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = createNoGoZoneSchema.safeParse(body);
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

  try {
    const [zone] = await db
      .insert(noGoZones)
      .values({
        repoId,
        filePattern: parsed.data.filePattern,
        reason: parsed.data.reason ?? null,
        createdByUserId: user.id,
      })
      .returning();

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "no_go_zone.created",
      targetType: "repo_guardrail",
      targetId: zone.id,
      metadata: { repoId, filePattern: zone.filePattern },
    });

    return NextResponse.json({ zone }, { status: 201 });
  } catch (err) {
    // unique(repo_id, file_pattern) violation → duplicate zone.
    // Drizzle wraps driver errors; the constraint name may sit on .cause.
    let cause: unknown = err;
    let isDuplicate = false;
    while (cause instanceof Error || (cause && typeof cause === "object")) {
      const msg = (cause as { message?: unknown }).message;
      if (typeof msg === "string" && msg.includes("no_go_zones_repo_id_file_pattern_unique")) {
        isDuplicate = true;
        break;
      }
      cause = (cause as { cause?: unknown }).cause;
    }
    if (isDuplicate) {
      return NextResponse.json(
        { error: "A no-go zone with this pattern already exists for this repository" },
        { status: 409 }
      );
    }
    throw err;
  }
});
