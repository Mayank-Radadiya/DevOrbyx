import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { Building2, ChevronRight, ShieldAlert } from "lucide-react";
import { db, blastRadiusRules, noGoZones, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import {
  GuardrailsConfigView,
  type BlastRadiusRuleRow,
  type NoGoZoneRow,
} from "@/components/repos/guardrails-config-view";

export const dynamic = "force-dynamic";

interface RepoGuardrailsPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoGuardrailsPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Repo Guardrails | ${slug} | DevOrbit`,
    description: `No-Go Zones and Blast Radius limits for repository ${repoId}.`,
  };
}

/**
 * Task 74 — repo-scope guardrail configuration page (No-Go Zones + Blast
 * Radius). Distinct from the org-level Custom Guardrails feature.
 */
export default async function RepoGuardrailsPage({ params }: RepoGuardrailsPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/settings/guardrails`);
  }

  const [org] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  const [userMembership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const [repo] = await db
    .select({ id: repos.id, fullName: repos.fullName })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  const zoneRows = await db
    .select({
      id: noGoZones.id,
      filePattern: noGoZones.filePattern,
      reason: noGoZones.reason,
      createdAt: noGoZones.createdAt,
    })
    .from(noGoZones)
    .where(eq(noGoZones.repoId, repo.id))
    .orderBy(asc(noGoZones.createdAt));

  const [ruleRow] = await db
    .select({
      id: blastRadiusRules.id,
      maxFilesChanged: blastRadiusRules.maxFilesChanged,
      maxLinesChanged: blastRadiusRules.maxLinesChanged,
    })
    .from(blastRadiusRules)
    .where(eq(blastRadiusRules.repoId, repo.id))
    .limit(1);

  const zones: NoGoZoneRow[] = zoneRows.map((z) => ({
    id: z.id,
    filePattern: z.filePattern,
    reason: z.reason,
    createdAt: z.createdAt.toISOString(),
  }));

  const rule: BlastRadiusRuleRow | null = ruleRow
    ? {
        id: ruleRow.id,
        maxFilesChanged: ruleRow.maxFilesChanged,
        maxLinesChanged: ruleRow.maxLinesChanged,
      }
    : null;

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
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
              href={`/dashboard/${org.slug}/repos/${repo.id}`}
              className="font-mono hover:text-foreground transition-colors"
            >
              {repo.fullName}
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <ShieldAlert className="size-4" />
              <span>Guardrails</span>
            </span>
          </div>

          <div>
            <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
              <span>Repo Guardrails</span>
              <Badge variant="secondary" className="font-mono text-xs font-normal">
                {repo.fullName}
              </Badge>
            </h1>
            <p className="max-w-2xl text-muted-foreground text-sm">
              No-Go Zones and Blast Radius limits enforced before any agent plan is approved.
            </p>
          </div>
        </div>

        <GuardrailsConfigView
          orgId={org.id}
          repoId={repo.id}
          initialZones={zones}
          initialRule={rule}
          userRole={userMembership.role}
        />
      </div>
    </div>
  );
}
