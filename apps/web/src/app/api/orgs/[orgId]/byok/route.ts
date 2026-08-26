import { NextResponse, type NextRequest } from "next/server";
import { eq, and } from "drizzle-orm";
import { db, byokKeys } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { putByokKey, deleteByokKey } from "@/lib/byok-client";
import { z } from "zod";

export const dynamic = "force-dynamic";

const putSchema = z.object({
  provider: z.enum(["anthropic", "openai"]),
  key: z.string().min(8).max(512),
});

/** GET /api/orgs/[orgId]/byok — configured providers (path refs only, never key material). */
export const GET = withRole("viewer", async (_req, { orgId }) => {
  const rows = await db
    .select({
      id: byokKeys.id,
      provider: byokKeys.provider,
      isActive: byokKeys.isActive,
      createdAt: byokKeys.createdAt,
      updatedAt: byokKeys.updatedAt,
    })
    .from(byokKeys)
    .where(eq(byokKeys.orgId, orgId));

  return NextResponse.json({ success: true, data: rows });
});

/** PUT /api/orgs/[orgId]/byok — owner stores/rotates a provider key. */
export const PUT = withRole("owner", async (req: NextRequest, { orgId, user }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = putSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const { provider, key } = parsed.data;

  const ok = await putByokKey(orgId, provider, key);
  if (!ok) {
    return NextResponse.json({ error: "Failed to store key" }, { status: 502 });
  }

  const vaultPath = `devorbyx/byok/${orgId}/${provider}`;
  try {
    // No unique constraint on (org_id, provider) — select-then-write keeps it
    // migration-free; BYOK writes are owner-only and rare.
    const existing = await db
      .select({ id: byokKeys.id })
      .from(byokKeys)
      .where(and(eq(byokKeys.orgId, orgId), eq(byokKeys.provider, provider)))
      .limit(1);

    if (existing.length > 0) {
      await db
        .update(byokKeys)
        .set({ vaultSecretPath: vaultPath, updatedAt: new Date() })
        .where(eq(byokKeys.id, existing[0].id));
    } else {
      await db.insert(byokKeys).values({
        orgId,
        provider,
        vaultSecretPath: vaultPath,
        createdByUserId: user.id,
      });
    }

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "byok.key.upsert",
      targetType: "byok_key",
      targetId: `${orgId}:${provider}`,
      metadata: { provider },
    });
  } catch (err) {
    console.error("[byok PUT]", err);
    return NextResponse.json({ error: "Failed to record key metadata" }, { status: 500 });
  }

  return NextResponse.json({ success: true, data: { provider } });
});

/** DELETE /api/orgs/[orgId]/byok?provider=openai — owner removes a key. */
export const DELETE = withRole("owner", async (req: NextRequest, { orgId, user }) => {
  const provider = new URL(req.url).searchParams.get("provider");
  if (provider !== "anthropic" && provider !== "openai") {
    return NextResponse.json({ error: "provider must be anthropic or openai" }, { status: 400 });
  }

  const ok = await deleteByokKey(orgId, provider);
  if (!ok) {
    return NextResponse.json({ error: "Failed to remove key" }, { status: 502 });
  }

  try {
    await db
      .delete(byokKeys)
      .where(and(eq(byokKeys.orgId, orgId), eq(byokKeys.provider, provider)));

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "byok.key.delete",
      targetType: "byok_key",
      targetId: `${orgId}:${provider}`,
      metadata: { provider },
    });
  } catch (err) {
    console.error("[byok DELETE]", err);
    return NextResponse.json({ error: "Failed to remove key metadata" }, { status: 500 });
  }

  return NextResponse.json({ success: true });
});
