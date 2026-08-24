import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, budgetCaps } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid } from "@/lib/rbac";
import { z } from "zod";

export const dynamic = "force-dynamic";

const patchCapSchema = z.object({
  capAmount: z.number().positive().max(99999999),
});

/** PATCH /api/orgs/[orgId]/budget-caps/[capId] — owner edits the cap amount. */
export const PATCH = withRole("owner", async (req: NextRequest, ctx) => {
  const resolved = (await ctx.params) ?? {};
  const orgId = String(resolved.orgId ?? "");
  const capId = String(resolved.capId ?? "");
  if (!isValidUuid(capId)) {
    return NextResponse.json({ error: "Invalid cap ID" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = patchCapSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const updated = await db
    .update(budgetCaps)
    .set({ capAmount: parsed.data.capAmount.toFixed(2), updatedAt: new Date() })
    .where(and(eq(budgetCaps.id, capId), eq(budgetCaps.orgId, orgId)))
    .returning({ id: budgetCaps.id });

  if (updated.length === 0) {
    return NextResponse.json({ error: "Budget cap not found" }, { status: 404 });
  }

  await logAuditAction({
    orgId,
    actorId: ctx.user.id,
    action: "budget_cap.update",
    targetType: "budget_cap",
    targetId: capId,
    metadata: { capAmount: parsed.data.capAmount },
  });

  return NextResponse.json({ success: true });
});

/** DELETE /api/orgs/[orgId]/budget-caps/[capId] — owner removes a cap. */
export const DELETE = withRole("owner", async (_req: NextRequest, ctx) => {
  const resolved = (await ctx.params) ?? {};
  const orgId = String(resolved.orgId ?? "");
  const capId = String(resolved.capId ?? "");
  if (!isValidUuid(capId)) {
    return NextResponse.json({ error: "Invalid cap ID" }, { status: 400 });
  }

  const deleted = await db
    .delete(budgetCaps)
    .where(and(eq(budgetCaps.id, capId), eq(budgetCaps.orgId, orgId)))
    .returning({ id: budgetCaps.id });

  if (deleted.length === 0) {
    return NextResponse.json({ error: "Budget cap not found" }, { status: 404 });
  }

  await logAuditAction({
    orgId,
    actorId: ctx.user.id,
    action: "budget_cap.delete",
    targetType: "budget_cap",
    targetId: capId,
  });

  return NextResponse.json({ success: true });
});
