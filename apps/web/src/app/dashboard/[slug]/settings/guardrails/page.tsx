import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Shield, Settings, Building2, ChevronRight } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import { GuardrailsManagementView } from "@/components/guardrails/guardrails-management-view";

export const dynamic = "force-dynamic";

interface GuardrailsSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: GuardrailsSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Custom Guardrails | ${slug} | DevOrbyx`,
    description: `Manage rules, compliance standards, and AI review guardrails for ${slug} on DevOrbyx.`,
  };
}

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
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Breadcrumb & Navigation Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <Link
              href={`/dashboard/${org.slug}`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Settings className="size-4" />
              <span>Settings</span>
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Shield className="size-4 text-primary" />
              <span>Custom Guardrails</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between pt-1">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
                <span>Custom AI Guardrails</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {org.slug}
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm max-w-2xl">
                Configure explicit rules, coding standards, and compliance instructions for the AI
                Project Brain to enforce during PR reviews and issue triage.
              </p>
            </div>
          </div>
        </div>

        {/* Guardrails Management View */}
        <GuardrailsManagementView
          orgId={org.id}
          orgSlug={org.slug}
          currentUserRole={currentUserRole}
          initialGuardrails={initialGuardrails}
          repos={orgRepos}
        />
      </div>
    </div>
  );
}
