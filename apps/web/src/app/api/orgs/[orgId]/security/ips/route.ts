import { NextResponse, type NextRequest } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, ipAllowlists, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { selfLockoutError } from "@/lib/ip-allowlist";
import { extractClientIp } from "@/lib/rate-limit";
import { isValidCidr } from "@/lib/network-utils";

export const dynamic = "force-dynamic";

const addIpRuleSchema = z.object({
  cidrBlock: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((value) => isValidCidr(value), {
      message: "Must be a valid IPv4 or IPv6 CIDR block (e.g. 192.168.1.0/24)",
    }),
  description: z.string().trim().max(255).optional(),
});

/**
 * GET /api/orgs/[orgId]/security/ips
 *
 * Protected with `withRole('owner')`. Lists the organization's IP allowlist.
 */
export const GET = withRole("owner", async (_req: NextRequest, { orgId }) => {
  try {
    const rows = await db
      .select({
        id: ipAllowlists.id,
        orgId: ipAllowlists.orgId,
        cidrBlock: ipAllowlists.cidrBlock,
        description: ipAllowlists.description,
        createdAt: ipAllowlists.createdAt,
      })
      .from(ipAllowlists)
      .where(eq(ipAllowlists.orgId, orgId))
      .orderBy(desc(ipAllowlists.createdAt));

    return NextResponse.json({ ips: rows }, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve IP allowlist",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * POST /api/orgs/[orgId]/security/ips
 *
 * Protected with `withRole('owner')` and gated to the Enterprise plan.
 *
 * Security:
 * - Self-lockout guard: before the very first rule is saved, the caller's
 *   current IP address must fall inside it. Otherwise the owner would
 *   instantly lock themselves (and everyone else) out of the organization.
 * - Duplicate CIDR blocks per org are rejected via the DB unique constraint.
 */
export const POST = withRole("owner", async (req: NextRequest, { user, orgId }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = addIpRuleSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parseResult.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { cidrBlock, description } = parseResult.data;

  try {
    // Enterprise tier gate (defense in depth — UI enforces this too)
    const [org] = await db
      .select({ plan: orgs.plan })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);
    if (!org || org.plan !== "enterprise") {
      return NextResponse.json(
        { error: "Forbidden: Enterprise plan required for IP allowlisting" },
        { status: 403 }
      );
    }

    // Self-lockout guard for the very first rule (spec requirement)
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(ipAllowlists)
      .where(eq(ipAllowlists.orgId, orgId));
    const lockout = selfLockoutError(count, extractClientIp(req), cidrBlock);
    if (lockout) {
      return NextResponse.json({ error: lockout }, { status: 400 });
    }

    const [rule] = await db
      .insert(ipAllowlists)
      .values({ orgId, cidrBlock, description: description ?? null })
      .returning();

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "ip_allowlist.created",
      targetType: "ip_allowlist",
      targetId: rule.id,
      metadata: { cidrBlock: rule.cidrBlock, description: rule.description },
    });

    return NextResponse.json({ ip: rule }, { status: 201 });
  } catch (error: unknown) {
    const err = error as { code?: string; message?: string };
    if (err?.code === "23505" || err?.message?.includes("ip_allowlists_org_id_cidr_unique")) {
      return NextResponse.json(
        { error: "This CIDR block already exists in the allowlist" },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "Failed to add IP rule", details: err?.message || "Internal database error" },
      { status: 500 }
    );
  }
});
