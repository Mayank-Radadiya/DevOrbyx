import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, ipAllowlists } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { invalidateOrgIpAllowlistCache } from "@/lib/ip-allowlist";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/**
 * Safely resolves target ruleId from route parameter context.
 */
async function resolveRuleId(params?: RouteParams): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.ruleId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * DELETE /api/orgs/[orgId]/security/ips/[ruleId]
 *
 * Protected with `withRole('owner')`.
 * Removes an IP allowlist rule. When the last rule is removed the
 * organization's network restriction is lifted entirely.
 *
 * Governance & Security Constraints:
 * - Tenant Isolation: strictly includes `WHERE id = ruleId AND org_id = orgId`
 *   so owners cannot delete rules belonging to other organizations.
 */
export const DELETE = withRole("owner", async (_req: NextRequest, { user, orgId, params }) => {
  const ruleId = await resolveRuleId(params);
  if (!ruleId) {
    return NextResponse.json({ error: "Invalid rule ID format" }, { status: 400 });
  }

  try {
    const [existing] = await db
      .select({ id: ipAllowlists.id, cidrBlock: ipAllowlists.cidrBlock })
      .from(ipAllowlists)
      .where(and(eq(ipAllowlists.id, ruleId), eq(ipAllowlists.orgId, orgId)))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "IP rule not found in this organization" },
        { status: 404 }
      );
    }

    await db
      .delete(ipAllowlists)
      .where(and(eq(ipAllowlists.id, ruleId), eq(ipAllowlists.orgId, orgId)));

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "ip_allowlist.deleted",
      targetType: "ip_allowlist",
      targetId: ruleId,
      metadata: { cidrBlock: existing.cidrBlock },
    });

    await invalidateOrgIpAllowlistCache(orgId);

    return NextResponse.json(
      { success: true, message: "IP rule deleted successfully" },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to delete IP rule", details: err?.message || "Internal database error" },
      { status: 500 }
    );
  }
});
