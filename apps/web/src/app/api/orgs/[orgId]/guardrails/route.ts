import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { db, guardrails, repos, type GuardrailSeverity } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid } from "@/lib/rbac";
import { createGuardrailSchema, type GuardrailWithRepo } from "@/lib/validations/guardrail";

export const dynamic = "force-dynamic";

/**
 * GET /api/orgs/[orgId]/guardrails
 *
 * Protected with `withRole('viewer')` (accessible to viewers, contributors, maintainers, owners).
 * Retrieves all configured custom guardrail rules for the organization,
 * including joined repository details if scoped to a specific repository.
 *
 * Query Parameters:
 * - `repoId` / `repo_id` (optional UUID): When provided, filters guardrails to include rules that apply
 *   either globally to the organization (repo_id IS NULL) OR specifically to the given repository.
 *   When omitted, returns all guardrails defined under the organization.
 */
export const GET = withRole("viewer", async (req: NextRequest, { orgId }) => {
  const { searchParams } = new URL(req.url);
  const rawRepoId = searchParams.get("repoId") || searchParams.get("repo_id");

  let targetRepoId: string | null = null;
  if (rawRepoId && rawRepoId.trim().length > 0) {
    const trimmed = rawRepoId.trim();
    if (!isValidUuid(trimmed)) {
      return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
    }
    targetRepoId = trimmed;
  }

  try {
    const queryCondition = targetRepoId
      ? and(
          eq(guardrails.orgId, orgId),
          or(isNull(guardrails.repoId), eq(guardrails.repoId, targetRepoId))
        )
      : eq(guardrails.orgId, orgId);

    const rawGuardrails = await db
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
      .where(queryCondition)
      .orderBy(asc(guardrails.createdAt));

    const result: GuardrailWithRepo[] = rawGuardrails.map((g) => ({
      id: g.id,
      orgId: g.orgId,
      repoId: g.repoId,
      name: g.name,
      description: g.description,
      severity: g.severity as GuardrailSeverity,
      isActive: g.isActive,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
      repo:
        g.repoId && g.repo?.id
          ? {
              id: g.repo.id,
              fullName: g.repo.fullName,
              isActive: g.repo.isActive,
            }
          : null,
    }));

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve guardrails",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * POST /api/orgs/[orgId]/guardrails
 *
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Creates a new custom guardrail rule for the organization or a specific repository.
 *
 * Governance & Security Constraints:
 * - Repo Validation: If `repo_id` / `repoId` is provided, verifies that the target repository
 *   actually belongs to the organization (`org_id == orgId`) before inserting the record.
 * - Tenant Isolation: Strictly enforces `orgId` as the parent organization.
 */
export const POST = withRole("maintainer", async (req: NextRequest, { user, orgId }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = createGuardrailSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { name, description, severity, repo_id, repoId, is_active, isActive } = parseResult.data;
  const targetRepoId = repo_id ?? repoId ?? null;
  const targetIsActive = is_active ?? isActive ?? true;

  try {
    // 1. Repo Validation: Verify repository belongs to this organization
    let attachedRepo: { id: string; fullName: string; isActive: boolean } | null = null;
    if (targetRepoId) {
      const [repo] = await db
        .select({
          id: repos.id,
          fullName: repos.fullName,
          isActive: repos.isActive,
        })
        .from(repos)
        .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
        .limit(1);

      if (!repo) {
        return NextResponse.json(
          { error: "Target repository not found in this organization" },
          { status: 404 }
        );
      }
      attachedRepo = repo;
    }

    // 2. Insert new guardrail record
    const [newGuardrail] = await db
      .insert(guardrails)
      .values({
        orgId,
        repoId: targetRepoId,
        name: name.trim(),
        description: description.trim(),
        severity: severity as GuardrailSeverity,
        isActive: targetIsActive,
      })
      .returning();

    // 3. Record audit log
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "guardrail.created",
      targetType: "guardrail",
      targetId: newGuardrail.id,
      metadata: {
        name: newGuardrail.name,
        severity: newGuardrail.severity,
        repoId: targetRepoId,
      },
    });

    const responseData: GuardrailWithRepo = {
      id: newGuardrail.id,
      orgId: newGuardrail.orgId,
      repoId: newGuardrail.repoId,
      name: newGuardrail.name,
      description: newGuardrail.description,
      severity: newGuardrail.severity as GuardrailSeverity,
      isActive: newGuardrail.isActive,
      createdAt: newGuardrail.createdAt,
      updatedAt: newGuardrail.updatedAt,
      repo: attachedRepo,
    };

    return NextResponse.json(responseData, { status: 201 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to create guardrail",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
