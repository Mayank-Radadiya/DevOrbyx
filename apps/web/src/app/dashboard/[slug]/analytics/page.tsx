import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { db, readDb, orgs, orgMemberships, repoMetrics, repos, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { AnalyticsDashboardView } from "@/components/analytics/analytics-dashboard-view";
import { TokenTracker, getOrgMonthlySpend } from "@/components/analytics/token-tracker";
import { budgetForPlan } from "@/lib/litellm-admin";

import { AnalyticsHeader } from "./analytics-header";

export const dynamic = "force-dynamic";

interface AnalyticsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Builds the metadata for workspace overview analytics. */
export async function generateMetadata({ params }: AnalyticsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Analytics | ${slug} | DevOrbyx`,
    description: `Organization-wide AI throughput, approval rates, and security health analytics across ${slug} on DevOrbyx.`,
  };
}

/** Checks workspace access and loads the overview analytics view. */
export default async function OrgAnalyticsPage({ params }: AnalyticsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/analytics`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
      plan: orgs.plan,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Fetch user's membership and check RBAC privileges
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
  const isAuthorized = hasRequiredRole(currentUserRole, "maintainer");

  // If user does not have owner or maintainer role, redirect or show restricted state
  if (!isAuthorized) {
    return (
      <AnalyticsHeader
        section="overview"
        slug={slug}
        organization={org.name}
        title="Organization analytics"
        description="Macro-level organizational analytics are restricted to organization owners and maintainers."
        restricted
      />
    );
  }

  // 3. Initial Server-Side Data Fetching (30-day default window)
  const defaultDays = 30;
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - defaultDays);
  startDate.setUTCHours(0, 0, 0, 0);

  // Fetch initial 30-day rollup time-series
  const metricRows = await readDb
    .select({
      date: repoMetrics.date,
      totalPrReviews: sql<number>`COALESCE(SUM(${repoMetrics.totalPrReviews}), 0)::int`,
      approvedPrs: sql<number>`COALESCE(SUM(${repoMetrics.approvedPrs}), 0)::int`,
      totalGuardrailViolations: sql<number>`COALESCE(SUM(${repoMetrics.totalGuardrailViolations}), 0)::int`,
      criticalViolations: sql<number>`COALESCE(SUM(${repoMetrics.criticalViolations}), 0)::int`,
    })
    .from(repoMetrics)
    .innerJoin(repos, eq(repoMetrics.repoId, repos.id))
    .where(and(eq(repos.orgId, org.id), gte(repoMetrics.date, startDate)))
    .groupBy(repoMetrics.date)
    .orderBy(asc(repoMetrics.date));

  let sumTotalPrReviews = 0;
  let sumApprovedPrs = 0;
  let sumTotalGuardrailViolations = 0;
  let sumCriticalViolations = 0;

  const initialTimeSeries = metricRows.map((r) => {
    const totalPrs = Number(r.totalPrReviews || 0);
    const approved = Number(r.approvedPrs || 0);
    const violations = Number(r.totalGuardrailViolations || 0);
    const critical = Number(r.criticalViolations || 0);

    sumTotalPrReviews += totalPrs;
    sumApprovedPrs += approved;
    sumTotalGuardrailViolations += violations;
    sumCriticalViolations += critical;

    const aiApprovalRate = totalPrs > 0 ? Number(((approved / totalPrs) * 100).toFixed(2)) : 0;
    const dateStr =
      r.date instanceof Date ? r.date.toISOString().split("T")[0] : String(r.date).split("T")[0];

    return {
      date: dateStr,
      totalPrReviews: totalPrs,
      approvedPrs: approved,
      aiApprovalRate,
      totalGuardrailViolations: violations,
      criticalViolations: critical,
    };
  });

  const overallAiApprovalRate =
    sumTotalPrReviews > 0 ? Number(((sumApprovedPrs / sumTotalPrReviews) * 100).toFixed(2)) : 0;

  const initialSummary = {
    days: defaultDays,
    totalPrReviews: sumTotalPrReviews,
    approvedPrs: sumApprovedPrs,
    overallAiApprovalRate,
    totalGuardrailViolations: sumTotalGuardrailViolations,
    criticalViolations: sumCriticalViolations,
  };

  // Fetch initial top repositories
  const repoRows = await readDb
    .select({
      repoId: repos.id,
      fullName: repos.fullName,
      defaultBranch: repos.defaultBranch,
      isActive: repos.isActive,
      totalPrReviews: sql<number>`COALESCE(SUM(${repoMetrics.totalPrReviews}), 0)::int`,
      approvedPrs: sql<number>`COALESCE(SUM(${repoMetrics.approvedPrs}), 0)::int`,
      totalGuardrailViolations: sql<number>`COALESCE(SUM(${repoMetrics.totalGuardrailViolations}), 0)::int`,
      criticalViolations: sql<number>`COALESCE(SUM(${repoMetrics.criticalViolations}), 0)::int`,
    })
    .from(repos)
    .innerJoin(repoMetrics, eq(repos.id, repoMetrics.repoId))
    .where(and(eq(repos.orgId, org.id), gte(repoMetrics.date, startDate)))
    .groupBy(repos.id, repos.fullName, repos.defaultBranch, repos.isActive);

  const formattedRepos = repoRows.map((r) => {
    const totalPrs = Number(r.totalPrReviews || 0);
    const approved = Number(r.approvedPrs || 0);
    const violations = Number(r.totalGuardrailViolations || 0);
    const critical = Number(r.criticalViolations || 0);
    const approvalRate = totalPrs > 0 ? Number(((approved / totalPrs) * 100).toFixed(2)) : 0;
    const repoParts = r.fullName.split("/");
    const repoName = repoParts.length > 1 ? repoParts[1] : r.fullName;

    return {
      repoId: r.repoId,
      repoName,
      fullName: r.fullName,
      totalPrReviews: totalPrs,
      approvedPrs: approved,
      aiApprovalRate: approvalRate,
      totalGuardrailViolations: violations,
      criticalViolations: critical,
    };
  });

  const initialMostActive = [...formattedRepos]
    .sort((a, b) => b.totalPrReviews - a.totalPrReviews)
    .slice(0, 5);

  const initialMostViolations = [...formattedRepos]
    .sort((a, b) => {
      if (b.criticalViolations !== a.criticalViolations) {
        return b.criticalViolations - a.criticalViolations;
      }
      return b.totalGuardrailViolations - a.totalGuardrailViolations;
    })
    .slice(0, 5);

  // Fetch monthly spend for organization owners
  let ownerMonthlySpend = 0;
  if (currentUserRole === "owner") {
    ownerMonthlySpend = await getOrgMonthlySpend(org.id);
  }

  return (
    <>
      <AnalyticsHeader
        section="overview"
        slug={slug}
        organization={org.name}
        title="Organization analytics"
        description="Review AI pull request activity, approvals, and security findings across your repositories."
      />

      {/* Token Tracker (visible only to Organization Owners) */}
      {currentUserRole === "owner" && (
        <TokenTracker
          orgId={org.id}
          userRole={currentUserRole}
          plan={org.plan}
          currentSpend={ownerMonthlySpend}
          maxBudget={budgetForPlan(org.plan)}
        />
      )}

      {/* Interactive Dashboard View */}
      <AnalyticsDashboardView
        orgId={org.id}
        orgSlug={org.slug}
        initialSummary={initialSummary}
        initialTimeSeries={initialTimeSeries}
        initialMostActive={initialMostActive}
        initialMostViolations={initialMostViolations}
      />
    </>
  );
}
