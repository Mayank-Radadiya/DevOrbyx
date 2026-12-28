import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { getOrgRoiAnalytics } from "@/lib/roi-analytics";
import { getOrgRoiPrBreakdown } from "@/lib/roi/queries";
import { RoiMetricCards } from "@/components/analytics/roi-metric-cards";
import { RoiMetricsGrid } from "@/components/analytics/roi-metrics-grid";
import { RoiRunsChart } from "@/components/analytics/roi-runs-chart";
import { RoiTrendChart } from "@/components/analytics/roi-trend-chart";
import { UnderlyingDataTable } from "@/components/analytics/underlying-data-table";
import { RoiFailuresTable } from "@/components/analytics/roi-failures-table";

import { AnalyticsHeader } from "../analytics-header";
import { EmptyState } from "@/components/ui/empty-state";

export const dynamic = "force-dynamic";

interface RoiPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Builds the metadata for workspace roi analytics. */
export async function generateMetadata({ params }: RoiPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `ROI Analytics | ${slug} | DevOrbyx`,
    description: `AI execution throughput, estimated engineering hours saved, and LLM budget burn-down for ${slug} on DevOrbyx.`,
  };
}

/** Checks workspace access and loads the roi analytics view. */
export default async function OrgRoiPage({ params }: RoiPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/analytics/roi`);
  }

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
  if (!hasRequiredRole(currentUserRole, "maintainer")) {
    return (
      <AnalyticsHeader
        section="roi"
        slug={slug}
        organization={org.name}
        title="Execution ROI and budget health"
        description="ROI analytics are restricted to organization owners and maintainers."
        restricted
      />
    );
  }

  const [roi, prBreakdown] = await Promise.all([
    getOrgRoiAnalytics({ orgId: org.id, days: 30 }),
    getOrgRoiPrBreakdown({ orgId: org.id }),
  ]);

  return (
    <>
      <AnalyticsHeader
        section="roi"
        slug={slug}
        organization={org.name}
        title="Execution ROI and budget health"
        description="Review successful executions, estimated engineering hours saved, and LLM spend over the last 30 days."
      />

      {roi.isEmpty ? (
        <EmptyState
          className="rounded-xl border border-dashed border-border bg-surface py-12"
          data-testid="roi-empty-state"
          title="No executions yet"
          description="ROI metrics will appear here once this organization runs its first AI execution."
        />
      ) : (
        <div className="space-y-6" data-testid="roi-dashboard">
          <RoiMetricCards roi={roi} />
          <RoiRunsChart trend={roi.trend} />
          {prBreakdown.hasSufficientData ? (
            <div className="space-y-6" data-testid="roi-methodology-section">
              <RoiMetricsGrid
                totalHoursSaved={prBreakdown.totalHoursSaved}
                avgCostPerPr={prBreakdown.avgCostPerPr}
                mergedCount={prBreakdown.rows.length}
              />
              <RoiTrendChart trend={prBreakdown.weeklyTrend} />
              <UnderlyingDataTable rows={prBreakdown.rows} />
            </div>
          ) : (
            <EmptyState
              className="rounded-xl border border-dashed border-border bg-surface py-12"
              data-testid="roi-gathering-data"
              title="Gathering data"
              description="More merged AI-assisted PRs and historical baselines for the same difficulty level are needed to compute per-PR ROI. The throughput metrics above are available now."
            />
          )}
          <RoiFailuresTable failures={roi.recentFailures} orgSlug={org.slug} />
        </div>
      )}
    </>
  );
}
