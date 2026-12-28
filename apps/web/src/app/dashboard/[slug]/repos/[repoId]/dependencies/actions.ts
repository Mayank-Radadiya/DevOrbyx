"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  db,
  dependencyVulnerabilities,
  dependencyVulnerabilityStatusZodSchema,
  orgMemberships,
  orgs,
  repos,
  type DependencyVulnerabilityStatus,
  type OrgRole,
} from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { orgSlugSchema } from "@/lib/validations/org";

const updateVulnerabilityStatusSchema = z.object({
  vulnerabilityId: z.string().uuid(),
  newStatus: dependencyVulnerabilityStatusZodSchema,
  orgSlug: orgSlugSchema,
  repoId: z.string().uuid(),
});

export interface UpdateVulnerabilityStatusResult {
  ok: boolean;
  error?: string;
  fieldErrors?: Partial<Record<keyof z.infer<typeof updateVulnerabilityStatusSchema>, string[]>>;
}

/**
 * Server action to update a dependency vulnerability's lifecycle status (e.g. mark as 'ignored' or 'open').
 * Requires at least 'contributor' role in the repository's organization.
 */
export async function updateVulnerabilityStatus(
  vulnerabilityId: string,
  newStatus: DependencyVulnerabilityStatus,
  orgSlug: string,
  repoId: string
): Promise<UpdateVulnerabilityStatusResult> {
  const parsed = updateVulnerabilityStatusSchema.safeParse({
    vulnerabilityId,
    newStatus,
    orgSlug,
    repoId,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid vulnerability update.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const session = await getServerSession();
  if (!session?.user?.id) {
    return { ok: false, error: "Unauthorized: Please sign in." };
  }

  const forbidden = {
    ok: false,
    error: "Forbidden: You do not have permission to update vulnerabilities.",
  };

  // 1. Resolve organization
  const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, orgSlug)).limit(1);

  if (!org) {
    return forbidden;
  }

  // 2. Check membership and permissions
  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!membership || !hasRequiredRole(membership.role as OrgRole, "contributor")) {
    return forbidden;
  }

  // 3. Verify repository belongs to organization
  const [repo] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    return { ok: false, error: "Repository not found." };
  }

  // 4. Update the vulnerability record
  const [updated] = await db
    .update(dependencyVulnerabilities)
    .set({
      status: newStatus,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(dependencyVulnerabilities.id, vulnerabilityId),
        eq(dependencyVulnerabilities.repoId, repo.id)
      )
    )
    .returning({ id: dependencyVulnerabilities.id });

  if (!updated) {
    return { ok: false, error: "Vulnerability not found." };
  }

  revalidatePath(`/dashboard/${orgSlug}/repos/${repoId}/dependencies`);
  return { ok: true };
}
