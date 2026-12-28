import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { BarChart3, Building2, CircleDollarSign, Flame } from "lucide-react";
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

export const dynamic = "force-dynamic";

interface RoiPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: RoiPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `ROI Analytics | ${slug} | DevOrbyx`,
    description: `AI execution throughput, estimated engineering hours saved, and LLM budget burn-down for ${slug} on DevOrbyx.`,
  };
}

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
      <div className="min-h-screen bg-background p-4 sm:p-8">
        <div className="mx-auto max-w-5xl space-y-6">
          <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">ROI Analytics</h1>
            <p className="text-muted-foreground text-sm">
              ROI analytics are restricted to organization owners and maintainers.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const [roi, prBreakdown] = await Promise.all([
    getOrgRoiAnalytics({ orgId: org.id, days: 30 }),
    getOrgRoiPrBreakdown({ orgId: org.id }),
  ]);

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-4 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground text-sm">
            <span className="flex items-center gap-1.5">
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </span>
            <span aria-hidden="true">/</span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <CircleDollarSign className="size-4 text-primary" />
              <span>ROI Analytics</span>
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Execution ROI &amp; Budget Health
              </h1>
              <p className="text-muted-foreground text-sm">
                Successful executions, estimated engineering hours saved, and LLM spend against your
                tier budget over the trailing 30 days.
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1 text-xs">
              <a
                href={`/dashboard/${slug}/analytics`}
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground"
              >
                <BarChart3 className="size-3.5" />
                <span>Overview</span>
              </a>
              <a
                href={`/dashboard/${slug}/analytics/roi`}
                className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground shadow-xs"
              >
                <CircleDollarSign className="size-3.5" />
                <span>ROI</span>
              </a>
              <a
                href={`/dashboard/${slug}/analytics/dora`}
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground"
              >
                <Flame className="size-3.5 text-amber-500" />
                <span>DORA Metrics</span>
              </a>
            </div>
          </div>
        </div>

        {roi.isEmpty ? (
          <div
            className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/80 bg-card/60 p-16 text-center"
            data-testid="roi-empty-state"
          >
            <CircleDollarSign className="size-10 text-muted-foreground/40 mb-3" />
            <p className="font-medium text-foreground">No executions yet</p>
            <p className="text-muted-foreground text-sm max-w-sm mt-1">
              ROI metrics will appear here once this organization runs its first AI execution.
            </p>
          </div>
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
              <div
                className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/80 bg-card/60 p-16 text-center"
                data-testid="roi-gathering-data"
              >
                <CircleDollarSign className="size-10 text-muted-foreground/40 mb-3" />
                <p className="font-medium text-foreground">Gathering Data</p>
                <p className="text-muted-foreground text-sm max-w-md mt-1">
                  More merged AI-assisted PRs — plus historical baselines for the same difficulty
                  level — are needed before per-PR ROI trends can be computed. The throughput
                  metrics above remain available in the meantime.
                </p>
              </div>
            )}
            <RoiFailuresTable failures={roi.recentFailures} orgSlug={org.slug} />
          </div>
        )}
      </div>
    </div>
  );
}
