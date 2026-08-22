import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, guardrails, repos, type GuardrailSeverity } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid } from "@/lib/rbac";
import { updateGuardrailSchema, type GuardrailWithRepo } from "@/lib/validations/guardrail";

export const dynamic = "force-dynamic";

/**
 * Safely resolves target guardrailId from route parameter context.
 */
async function resolveGuardrailId(params?: RouteParams): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.guardrailId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * GET /api/orgs/[orgId]/guardrails/[guardrailId]
 *
 * Protected with `withRole('viewer')` (viewers, contributors, maintainers, owners).
 * Retrieves a single custom guardrail by ID within the organization context.
 */
export const GET = withRole("viewer", async (_req: NextRequest, { orgId, params }) => {
  const guardrailId = await resolveGuardrailId(params);
  if (!guardrailId) {
    return NextResponse.json({ error: "Invalid guardrail ID format" }, { status: 400 });
  }

  try {
    const [found] = await db
      .select({
        id: guardrails.id,
        orgId: guardrails.orgId,
        repoId: guardrails.repoId,
        name: guardrails.name,
        description: guardrails.description,
        severity: guardrails.severity,
        isActive: guardrails.isActive,
        createdAt: guardrails.createdAt,
        updatedAt: guardrails.updatedAt,
        repo: {
          id: repos.id,
          fullName: repos.fullName,
          isActive: repos.isActive,
        },
      })
      .from(guardrails)
      .leftJoin(repos, eq(guardrails.repoId, repos.id))
      .where(and(eq(guardrails.id, guardrailId), eq(guardrails.orgId, orgId)))
      .limit(1);

    if (!found) {
      return NextResponse.json(
        { error: "Guardrail not found in this organization" },
        { status: 404 }
      );
    }

    const responseData: GuardrailWithRepo = {
      id: found.id,
      orgId: found.orgId,
      repoId: found.repoId,
      name: found.name,
      description: found.description,
      severity: found.severity as GuardrailSeverity,
      isActive: found.isActive,
      createdAt: found.createdAt,
      updatedAt: found.updatedAt,
      repo:
        found.repoId && found.repo?.id
          ? {
              id: found.repo.id,
              fullName: found.repo.fullName,
              isActive: found.repo.isActive,
            }
          : null,
    };

    return NextResponse.json(responseData, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve guardrail",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * PATCH /api/orgs/[orgId]/guardrails/[guardrailId]
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Updates an existing custom guardrail's fields or active status.
 *
 * Governance & Security Constraints:
 * - Tenant Isolation: Strictly includes `WHERE id = guardrailId AND org_id = orgId`
 *   to ensure maintainers cannot modify guardrails belonging to other organizations.
 * - Repo Validation: If updating repo_id, verifies the target repository belongs to this org.
 */
export const PATCH = withRole("maintainer", async (req: NextRequest, { user, orgId, params }) => {
  const guardrailId = await resolveGuardrailId(params);
  if (!guardrailId) {
    return NextResponse.json({ error: "Invalid guardrail ID format" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = updateGuardrailSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  try {
    // 1. Verify existing guardrail belongs to this organization
    const [existing] = await db
      .select({
        id: guardrails.id,
        orgId: guardrails.orgId,
        repoId: guardrails.repoId,
      })
      .from(guardrails)
      .where(and(eq(guardrails.id, guardrailId), eq(guardrails.orgId, orgId)))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "Guardrail not found in this organization" },
        { status: 404 }
      );
    }

    const { name, description, severity, repo_id, repoId, is_active, isActive } = parseResult.data;

    // 2. Check target repo if updating repoId
    let targetRepoId: string | null | undefined = undefined;
    if (repo_id !== undefined || repoId !== undefined) {
      targetRepoId = repo_id ?? repoId ?? null;
      if (targetRepoId) {
        const [repo] = await db
          .select({ id: repos.id })
          .from(repos)
          .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
          .limit(1);

        if (!repo) {
          return NextResponse.json(
            { error: "Repository does not belong to this organization" },
            { status: 404 }
          );
        }
      }
    }

    const updateFields: {
      name?: string;
      description?: string;
      severity?: GuardrailSeverity;
      repoId?: string | null;
      isActive?: boolean;
      updatedAt: Date;
    } = {
      updatedAt: new Date(),
    };

    if (name !== undefined) updateFields.name = name.trim();
    if (description !== undefined) updateFields.description = description.trim();
    if (severity !== undefined) updateFields.severity = severity as GuardrailSeverity;
    if (targetRepoId !== undefined) updateFields.repoId = targetRepoId;
    if (is_active !== undefined) updateFields.isActive = is_active;
    if (isActive !== undefined) updateFields.isActive = isActive;

    const [updated] = await db
      .update(guardrails)
      .set(updateFields)
      .where(and(eq(guardrails.id, guardrailId), eq(guardrails.orgId, orgId)))
      .returning();

    // 3. Record audit log
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "guardrail.updated",
      targetType: "guardrail",
      targetId: guardrailId,
      metadata: {
        name: updated.name,
        changes: parseResult.data,
      },
    });

    // Query attached repo details if applicable
    let attachedRepo: { id: string; fullName: string; isActive: boolean } | null = null;
    if (updated.repoId) {
      const [repo] = await db
        .select({
          id: repos.id,
          fullName: repos.fullName,
          isActive: repos.isActive,
        })
        .from(repos)
        .where(eq(repos.id, updated.repoId))
        .limit(1);

      if (repo) attachedRepo = repo;
    }

    const responseData: GuardrailWithRepo = {
      id: updated.id,
      orgId: updated.orgId,
      repoId: updated.repoId,
      name: updated.name,
      description: updated.description,
      severity: updated.severity as GuardrailSeverity,
      isActive: updated.isActive,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
      repo: attachedRepo,
    };

    return NextResponse.json(responseData, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to update guardrail",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * DELETE /api/orgs/[orgId]/guardrails/[guardrailId]
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Removes a custom guardrail rule permanently from the organization.
 *
 * Governance & Security Constraints:
 * - Tenant Isolation: Strictly includes `WHERE id = guardrailId AND org_id = orgId`
 *   to ensure maintainers cannot delete guardrails from other organizations.
 */
export const DELETE = withRole("maintainer", async (_req: NextRequest, { user, orgId, params }) => {
  const guardrailId = await resolveGuardrailId(params);
  if (!guardrailId) {
    return NextResponse.json({ error: "Invalid guardrail ID format" }, { status: 400 });
  }

  try {
    // 1. Verify existence before deletion
    const [existing] = await db
      .select({ id: guardrails.id, name: guardrails.name })
      .from(guardrails)
      .where(and(eq(guardrails.id, guardrailId), eq(guardrails.orgId, orgId)))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: "Guardrail not found in this organization" },
        { status: 404 }
      );
    }

    // 2. Delete guardrail
    await db
      .delete(guardrails)
      .where(and(eq(guardrails.id, guardrailId), eq(guardrails.orgId, orgId)));

    // 3. Record audit log
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "guardrail.deleted",
      targetType: "guardrail",
      targetId: guardrailId,
      metadata: {
        name: existing.name,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Guardrail deleted successfully",
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to delete guardrail",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
