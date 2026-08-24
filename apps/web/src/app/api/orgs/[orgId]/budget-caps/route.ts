import { NextResponse, type NextRequest } from "next/server";
import { eq, isNull } from "drizzle-orm";
import { db, budgetCaps, issues, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid } from "@/lib/rbac";
import { z } from "zod";

export const dynamic = "force-dynamic";

const createCapSchema = z
  .object({
    capType: z.enum(["per_issue", "per_repo_monthly", "per_org_monthly"]),
    capAmount: z.number().positive().max(99999999),
    repoId: z.string().uuid().nullish(),
    issueId: z.string().uuid().nullish(),
  })
  .refine(
    (v) => (v.capType === "per_issue" && !!v.issueId) || (v.capType !== "per_issue" && !v.issueId),
    { message: "per_issue caps require issueId; other cap types must not set it" }
  );

/** GET /api/orgs/[orgId]/budget-caps — list all caps with spend + scope labels. */
export const GET = withRole("viewer", async (_req, { orgId }) => {
  const rows = await db
    .select({
      id: budgetCaps.id,
      capType: budgetCaps.capType,
      capAmount: budgetCaps.capAmount,
      currentSpend: budgetCaps.currentSpend,
      periodStart: budgetCaps.periodStart,
      repoId: budgetCaps.repoId,
      repoName: repos.fullName,
      issueId: budgetCaps.issueId,
      issueNumber: issues.githubIssueNumber,
      issueTitle: issues.title,
      createdAt: budgetCaps.createdAt,
    })
    .from(budgetCaps)
    .leftJoin(repos, eq(budgetCaps.repoId, repos.id))
    .leftJoin(issues, eq(budgetCaps.issueId, issues.id))
    .where(eq(budgetCaps.orgId, orgId));

  return NextResponse.json({ success: true, data: rows });
});

/** POST /api/orgs/[orgId]/budget-caps — owner creates a cap (upsert per unique scope). */
export const POST = withRole("owner", async (req: NextRequest, { orgId, user }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createCapSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const { capType, capAmount, repoId, issueId } = parsed.data;

  if (repoId && !isValidUuid(repoId)) {
    return NextResponse.json({ error: "Invalid repository ID" }, { status: 400 });
  }

  try {
    // Unique constraint is (org_id, repo_id, cap_type); org-wide rows have NULL repo
    // and are covered by the partial unique index (org_id, cap_type) WHERE repo_id IS NULL.
    const conflict = repoId
      ? { target: [budgetCaps.orgId, budgetCaps.repoId, budgetCaps.capType] }
      : {
          target: [budgetCaps.orgId, budgetCaps.capType],
          targetWhere: isNull(budgetCaps.repoId),
        };

    const [cap] = await db
      .insert(budgetCaps)
      .values({
        orgId,
        repoId: repoId ?? null,
        issueId: issueId ?? null,
        capType,
        capAmount: capAmount.toFixed(2),
        createdByUserId: user.id,
        periodStart: new Date(),
      })
      .onConflictDoUpdate({
        ...conflict,
        set: { capAmount: capAmount.toFixed(2), updatedAt: new Date() },
      })
      .returning({ id: budgetCaps.id });

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "budget_cap.upsert",
      targetType: "budget_cap",
      targetId: cap.id,
      metadata: { capType, capAmount },
    });

    return NextResponse.json({ success: true, id: cap.id }, { status: 201 });
  } catch (err) {
    console.error("[budget-caps POST]", err);
    return NextResponse.json({ error: "Failed to save budget cap" }, { status: 500 });
  }
});
