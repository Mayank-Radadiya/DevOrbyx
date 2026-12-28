import { NextRequest, NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";

import { db, modelConfigs, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid } from "@/lib/rbac";
import { isAllowedModel, MODEL_CATALOG } from "@/lib/model-catalog";

export const dynamic = "force-dynamic";

const putSchema = z.object({
  provider: z.enum(["anthropic", "openai"]),
  modelName: z.string().min(1).max(128),
  isDefault: z.boolean().optional().default(true),
});

/** Task 115: only catalog-listed non-embedding chat models are selectable. */
function isSelectableChatModel(provider: string, modelName: string): boolean {
  if (!isAllowedModel(modelName)) return false;
  const entry = MODEL_CATALOG.find((m) => m.name === modelName);
  return !!entry && entry.provider === provider && !entry.embedding;
}

function resolveTargetRepoId(raw: string | string[] | undefined): string | null {
  if (!raw) return null;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return isValidUuid(value) ? value : null;
}

/** Lists model choices for the organization’s repository. */
export const GET = withRole("viewer", async (_req: NextRequest, { orgId, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  if (!repoId) {
    return NextResponse.json({ error: "Invalid identifiers" }, { status: 400 });
  }

  const rows = await db
    .select({
      id: modelConfigs.id,
      provider: modelConfigs.provider,
      modelName: modelConfigs.modelName,
      isDefault: modelConfigs.isDefault,
    })
    .from(modelConfigs)
    .innerJoin(repos, eq(modelConfigs.repoId, repos.id))
    .where(and(eq(modelConfigs.repoId, repoId), eq(repos.orgId, orgId)));

  return NextResponse.json({ success: true, configs: rows });
});

/** Updates model choices for the organization’s repository. */
export const PUT = withRole("maintainer", async (req: NextRequest, { user, orgId, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  if (!repoId) {
    return NextResponse.json({ error: "Invalid identifiers" }, { status: 400 });
  }

  const parsed = putSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed" }, { status: 400 });
  }
  const { provider, modelName, isDefault } = parsed.data;

  if (!isSelectableChatModel(provider, modelName)) {
    return NextResponse.json(
      { error: `Unsupported model for provider ${provider}: ${modelName}` },
      { status: 400 }
    );
  }

  const [repo] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);

  if (!repo) {
    return NextResponse.json(
      { error: "Repository not found in this organization" },
      { status: 404 }
    );
  }

  const [row] = await db
    .insert(modelConfigs)
    .values({ repoId, provider, modelName, isDefault })
    .onConflictDoUpdate({
      target: [modelConfigs.repoId, modelConfigs.provider],
      set: { modelName, isDefault, updatedAt: new Date() },
    })
    .returning();

  if (isDefault) {
    await db
      .update(modelConfigs)
      .set({ isDefault: false })
      .where(
        and(
          eq(modelConfigs.repoId, repoId),
          ne(modelConfigs.id, row.id),
          eq(modelConfigs.isDefault, true)
        )
      );
    await db.update(modelConfigs).set({ isDefault: true }).where(eq(modelConfigs.id, row.id));
  }

  await logAuditAction({
    actorId: user.id,
    action: "model_config.upsert",
    targetType: "repo",
    targetId: repoId,
    orgId,
    metadata: { provider, modelName, isDefault },
  });

  return NextResponse.json({ success: true, config: row });
});
