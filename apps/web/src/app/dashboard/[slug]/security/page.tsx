import React, { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { SlidersHorizontal } from "lucide-react";
import {
  db,
  orgs,
  orgMemberships,
  repos,
  guardrails,
  guardrailLogs,
  remediationTasks,
  type OrgRole,
} from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import {
  computeSecurityStats,
  normalizeSeverity,
  type GuardrailViolationLog,
  type SecurityGuardrailOption,
  type SecurityRepoOption,
} from "@/lib/security";
import { PageHeader } from "@/components/redesign/page-header";
import { Button } from "@/components/ui/button";
import { TableSkeleton } from "@/components/settings/table-skeleton";
import { SecurityStatsCards } from "@/components/security/stats-cards";
import { ViolationTable } from "@/components/security/violation-table";

export const dynamic = "force-dynamic";

interface SecurityPageProps {
  params: Promise<{
    slug: string;
  }>;
  searchParams?: Promise<{
    severity?: string;
    repo?: string;
    repoId?: string;
    guardrail?: string;
    guardrailId?: string;
    page?: string;
  }>;
}

/** Names the workspace security report in page metadata. */
export async function generateMetadata({ params }: SecurityPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Security Insights | ${slug}`,
    description: `Real-time security insights, policy violation trends, and guardrail observability for ${slug} on DevOrbyx.`,
  };
}

/** Loads workspace policy posture and the violation ledger after checking membership. */
export default async function SecurityInsightsPage({ params, searchParams }: SecurityPageProps) {
  const { slug } = await params;
  const _rawSearchParams = searchParams ? await searchParams : {};
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/security`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Require membership — all roles (viewer and above) have read access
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
  const canManageGuardrails = hasRequiredRole(currentUserRole, "maintainer");

  // 3. Fetch active repositories for the organization (to populate filters)
  const activeRepos = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
    })
    .from(repos)
    .where(and(eq(repos.orgId, org.id), eq(repos.isActive, true)))
    .orderBy(asc(repos.fullName));

  const repoOptions: SecurityRepoOption[] = activeRepos.map((r) => ({
    id: r.id,
    fullName: r.fullName,
  }));

  // 4. Fetch configured guardrails for the organization (to populate filters)
  const orgGuardrails = await db
    .select({
      id: guardrails.id,
      name: guardrails.name,
    })
    .from(guardrails)
    .where(eq(guardrails.orgId, org.id))
    .orderBy(asc(guardrails.name));

  const guardrailOptions: SecurityGuardrailOption[] = orgGuardrails.map((g) => ({
    id: g.id,
    name: g.name,
  }));

  // 5. Fetch violation logs from guardrail_logs for initial server render & aggregate stats
  const allViolationRows = await db
    .select({
      id: guardrailLogs.id,
      orgId: guardrailLogs.orgId,
      repoId: guardrailLogs.repoId,
      guardrailId: guardrailLogs.guardrailId,
      pullRequestNumber: guardrailLogs.pullRequestNumber,
      filePath: guardrailLogs.filePath,
      severity: guardrailLogs.severity,
      message: guardrailLogs.message,
      createdAt: guardrailLogs.createdAt,
      repo: {
        id: repos.id,
        fullName: repos.fullName,
      },
      guardrail: {
        id: guardrails.id,
        name: guardrails.name,
      },
      remediationTask: {
        id: remediationTasks.id,
        status: remediationTasks.status,
        prUrl: remediationTasks.prUrl,
        prNumber: remediationTasks.prNumber,
      },
    })
    .from(guardrailLogs)
    .leftJoin(repos, eq(guardrailLogs.repoId, repos.id))
    .leftJoin(guardrails, eq(guardrailLogs.guardrailId, guardrails.id))
    .leftJoin(remediationTasks, eq(guardrailLogs.id, remediationTasks.guardrailLogId))
    .where(eq(guardrailLogs.orgId, org.id))
    .orderBy(desc(guardrailLogs.createdAt));

  const initialLogs: GuardrailViolationLog[] = (allViolationRows || []).map((r) => {
    const repoName = r.repo?.fullName || "Deleted Repository";
    const guardrailName = r.guardrail?.name || "Custom Policy";
    const prNum = r.pullRequestNumber ?? null;

    return {
      id: r.id,
      orgId: r.orgId,
      repoId: r.repoId,
      repoName,
      guardrailId: r.guardrailId,
      guardrailName,
      severity: normalizeSeverity(r.severity),
      message: r.message,
      filePath: r.filePath,
      prNumber: prNum,
      pullRequestNumber: prNum,
      prUrl:
        prNum && r.repo?.fullName ? `https://github.com/${r.repo.fullName}/pull/${prNum}` : null,
      createdAt: new Date(r.createdAt).toISOString(),
      repo: r.repo,
      guardrail: r.guardrail,
      remediationTask: r.remediationTask?.id ? r.remediationTask : null,
    };
  });

  const stats = computeSecurityStats(initialLogs);

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8" data-testid="security-dashboard-page">
      <div className="min-w-0 space-y-2">
        <p className="min-w-0 truncate text-caption text-text-muted" title={org.name}>{org.name}</p>
        <PageHeader
          title="Security Insights"
          description="Track guardrail violations and investigate the rules and repositories involved."
          action={canManageGuardrails && (
            <Button
              variant="outline"
              render={<Link href={`/dashboard/${org.slug}/settings/guardrails`} />}
              data-testid="manage-guardrails-link"
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              Manage Guardrails
            </Button>
          )}
        />
      </div>

      <SecurityStatsCards stats={stats} />

      <section className="min-w-0 space-y-4" aria-labelledby="violation-log-title">
        <h2 id="violation-log-title" className="text-section font-medium tracking-tight text-text">
          Guardrail Violations Log
        </h2>
        <Suspense fallback={<TableSkeleton columns={6} />}>
          <ViolationTable
            orgId={org.id}
            orgSlug={org.slug}
            canManageGuardrails={canManageGuardrails}
            repos={repoOptions}
            guardrails={guardrailOptions}
            initialLogs={initialLogs.slice(0, 20)}
            initialTotal={initialLogs.length}
          />
        </Suspense>
      </section>
    </div>
  );
}
