import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  orgs,
  orgMemberships,
  repos,
  guardrails,
  type OrgRole,
  type GuardrailSeverity,
} from "@/db";
import { getServerSession } from "@/lib/auth";
import type { GuardrailWithRepo } from "@/lib/validations/guardrail";
import { BillingSettingsFrame } from "@/components/settings/billing-settings-frame";
import { GuardrailsManagementView } from "@/components/guardrails/guardrails-management-view";

export const dynamic = "force-dynamic";

interface GuardrailsSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Names the workspace guardrails route. */
export async function generateMetadata({ params }: GuardrailsSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Custom Guardrails | ${slug} | DevOrbyx`,
    description: `Manage rules, compliance standards, and AI review guardrails for ${slug} on DevOrbyx.`,
  };
}

/** Shows the workspace guardrails and management controls available to the current role. */
export default async function GuardrailsSettingsPage({ params }: GuardrailsSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/guardrails`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
      createdAt: orgs.createdAt,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Check current user's membership and active role
  const [userMembership] = await db
    .select({
      role: orgMemberships.role,
    })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const currentUserRole = userMembership.role as OrgRole;

  // 3. Fetch organization active repositories for scoping dropdown
  const orgRepos = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
      isActive: repos.isActive,
    })
    .from(repos)
    .where(eq(repos.orgId, org.id))
    .orderBy(repos.fullName);

  // 4. Fetch all organization guardrails with repo details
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
    .where(eq(guardrails.orgId, org.id))
    .orderBy(desc(guardrails.createdAt));

  const initialGuardrails: GuardrailWithRepo[] = rawGuardrails.map((g) => ({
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

  return (
    <BillingSettingsFrame
      title="Custom AI Guardrails"
      description="Set rules and compliance standards for AI pull request reviews and issue triage."
      breadcrumb={{ org, current: "Custom Guardrails" }}
    >
      <GuardrailsManagementView
        orgId={org.id}
        orgSlug={org.slug}
        currentUserRole={currentUserRole}
        initialGuardrails={initialGuardrails}
        repos={orgRepos}
      />
    </BillingSettingsFrame>
  );
}
