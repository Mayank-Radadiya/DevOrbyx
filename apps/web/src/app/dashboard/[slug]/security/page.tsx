import React, { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { Shield, Building2, SlidersHorizontal, ShieldAlert } from "lucide-react";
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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

export async function generateMetadata({ params }: SecurityPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Security Insights | ${slug} | DevOrbit`,
    description: `Real-time security insights, policy violation trends, and guardrail observability for ${slug} on DevOrbit.`,
  };
}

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
    <div className="min-h-screen bg-background p-4 sm:p-8" data-testid="security-dashboard-page">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground text-sm">
            <span className="flex items-center gap-1.5 hover:text-foreground transition-colors">
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </span>
            <span aria-hidden="true">/</span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Shield className="size-4" />
              <span>Security</span>
            </span>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <span>Security Insights</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {org.slug}
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm">
                Real-time visibility into guardrail violations, policy compliance trends, and
                repository noise.
              </p>
            </div>

            {canManageGuardrails && (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  render={<Link href={`/dashboard/${org.slug}/settings/guardrails`} />}
                  className="text-xs"
                  data-testid="manage-guardrails-link"
                >
                  <SlidersHorizontal className="size-3.5 mr-1.5" />
                  Manage Guardrails
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Overview Statistics Cards */}
        <SecurityStatsCards stats={stats} />

        {/* Violations Data Table Card */}
        <Card className="border-border/80 shadow-xs">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <CardTitle className="text-lg font-semibold flex items-center gap-2">
                  <ShieldAlert className="size-5 text-primary" />
                  <span>Guardrail Violations Log</span>
                </CardTitle>
                <CardDescription>
                  Detailed audit of policy violations detected by Project Brain across automated
                  pull request reviews.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<TableSkeleton columns={6} />}>
              <ViolationTable
                orgId={org.id}
                orgSlug={org.slug}
                repos={repoOptions}
                guardrails={guardrailOptions}
                initialLogs={initialLogs.slice(0, 20)}
                initialTotal={initialLogs.length}
              />
            </Suspense>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
