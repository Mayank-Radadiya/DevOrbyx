import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { logAuditAction } from "@/lib/audit-logger";
import { z } from "zod";

export const dynamic = "force-dynamic";

const sponsorshipSchema = z.object({
  isSponsored: z.boolean(),
  sponsorOrgId: z.string().uuid().optional(),
});

/**
 * PATCH /api/orgs/[orgId]/repos/[repoId]/sponsorship — Task 169.
 * Maintainer+ only. Marks a repo as sponsored and links it to an org's
 * billing (defaults to the owning org = self-sponsored OSS).
 * Runs keep runs.orgId = owning org for governance; cost dashboards resolve
 * the billing org via getBillingOrgId (sponsor wins when set).
 */
export const PATCH = withRole("maintainer", async (req: NextRequest, { user, orgId, params }) => {
  const resolved = (await params) ?? {};
  const rawRepo = Array.isArray(resolved.repoId) ? resolved.repoId[0] : resolved.repoId;
  if (!rawRepo || !isValidUuid(rawRepo)) {
    return NextResponse.json({ error: "Invalid repository ID" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const parsed = sponsorshipSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const [repo] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(and(eq(repos.id, rawRepo), eq(repos.orgId, orgId)))
    .limit(1);
  if (!repo) {
    return NextResponse.json(
      { error: "Repository not found in this organization" },
      { status: 404 }
    );
  }

  const sponsorOrgId = parsed.data.isSponsored ? (parsed.data.sponsorOrgId ?? orgId) : null;
  await db
    .update(repos)
    .set({ isSponsored: parsed.data.isSponsored, sponsorOrgId })
    .where(eq(repos.id, rawRepo));

  await logAuditAction({
    orgId,
    actorId: user.id,
    action: parsed.data.isSponsored ? "repo.sponsored" : "repo.unsponsored",
    targetType: "repo",
    targetId: rawRepo,
    metadata: { sponsorOrgId },
  });

  return NextResponse.json(
    { success: true, isSponsored: parsed.data.isSponsored, sponsorOrgId },
    { status: 200 }
  );
});
