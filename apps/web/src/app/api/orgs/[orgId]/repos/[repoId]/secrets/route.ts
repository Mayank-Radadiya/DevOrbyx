import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, leakedSecrets, leakedSecretStatusEnum, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

const updateSecretStatusSchema = z.object({
  secretId: z.string().uuid(),
  status: z.enum(leakedSecretStatusEnum.enumValues),
});

/**
 * GET /api/orgs/[orgId]/repos/[repoId]/secrets
 *
 * Lists all leaked-secret findings for the repository (Task 130).
 * Raw secret values are never stored or returned — only truncated hints.
 * Accessible to any org member with at least viewer role.
 */
export const GET = withRole("viewer", async (_req: NextRequest, { orgId, params }) => {
  const resolved = await Promise.resolve(params);
  const targetRepoId = resolved?.repoId;
  if (!targetRepoId || !isValidUuid(targetRepoId)) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  try {
    const [repo] = await db
      .select({ id: repos.id })
      .from(repos)
      .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!repo) {
      return NextResponse.json(
        { error: "Repository not found in this organization" },
        { status: 404 }
      );
    }

    const secrets = await db
      .select({
        id: leakedSecrets.id,
        commitSha: leakedSecrets.commitSha,
        filePath: leakedSecrets.filePath,
        lineNumber: leakedSecrets.lineNumber,
        secretType: leakedSecrets.secretType,
        status: leakedSecrets.status,
        createdAt: leakedSecrets.createdAt,
        updatedAt: leakedSecrets.updatedAt,
      })
      .from(leakedSecrets)
      .where(and(eq(leakedSecrets.orgId, orgId), eq(leakedSecrets.repoId, targetRepoId)))
      .orderBy(desc(leakedSecrets.createdAt))
      .limit(200);

    return NextResponse.json({ success: true, secrets }, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to list leaked secrets",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * PATCH /api/orgs/[orgId]/repos/[repoId]/secrets
 *
 * Updates the triage status of a leaked-secret finding ('resolved' | 'false_positive'
 * | 'open'). Gated to maintainers and owners.
 */
export const PATCH = withRole("maintainer", async (req: NextRequest, { user, orgId, params }) => {
  const resolved = await Promise.resolve(params);
  const targetRepoId = resolved?.repoId;
  if (!targetRepoId || !isValidUuid(targetRepoId)) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const parsed = updateSecretStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { secretId, status } = parsed.data;

  try {
    const [updated] = await db
      .update(leakedSecrets)
      .set({ status, updatedAt: new Date() })
      .where(
        and(
          eq(leakedSecrets.id, secretId),
          eq(leakedSecrets.orgId, orgId),
          eq(leakedSecrets.repoId, targetRepoId)
        )
      )
      .returning({ id: leakedSecrets.id });

    if (!updated) {
      return NextResponse.json(
        { error: "Leaked secret finding not found in this repository" },
        { status: 404 }
      );
    }

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "secret.status_updated",
      targetType: "leaked_secret",
      targetId: secretId,
      metadata: { repoId: targetRepoId, status },
    });

    return NextResponse.json({ success: true, id: updated.id, status }, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to update leaked secret", details: err?.message || "Internal error" },
      { status: 500 }
    );
  }
});
