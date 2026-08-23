import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, noGoZones, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";

function resolveTargetRepoId(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Task 72 — delete a No-Go Zone. Maintainer+ only.
 */
export const DELETE = withRole("maintainer", async (req, { user, orgId, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  const zoneId = resolveTargetRepoId(resolved.zoneId);
  if (!repoId || !zoneId) {
    return NextResponse.json({ error: "Invalid identifiers" }, { status: 400 });
  }

  const [zone] = await db
    .select({
      id: noGoZones.id,
      filePattern: noGoZones.filePattern,
      repoId: noGoZones.repoId,
    })
    .from(noGoZones)
    .innerJoin(repos, eq(noGoZones.repoId, repos.id))
    .where(and(eq(noGoZones.id, zoneId), eq(noGoZones.repoId, repoId), eq(repos.orgId, orgId)))
    .limit(1);

  if (!zone) {
    return NextResponse.json({ error: "Zone not found" }, { status: 404 });
  }

  await db.delete(noGoZones).where(eq(noGoZones.id, zone.id));

  await logAuditAction({
    orgId,
    actorId: user.id,
    action: "no_go_zone.deleted",
    targetType: "repo_guardrail",
    targetId: zone.id,
    metadata: { filePattern: zone.filePattern },
  });

  return NextResponse.json({ success: true });
});
