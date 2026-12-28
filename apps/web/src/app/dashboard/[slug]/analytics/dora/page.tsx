import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { BarChart3, Building2, Flame, GitPullRequest, Layers } from "lucide-react";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { getDoraMetrics } from "@/lib/dora";
import { DoraDashboardView } from "@/components/analytics/dora-dashboard-view";

export const dynamic = "force-dynamic";

interface DoraPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: DoraPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `DORA Metrics | ${slug} | DevOrbyx`,
    description: `Executive DORA Metrics (Deployment Frequency, Lead Time, Change Failure Rate, MTTR) for ${slug} on DevOrbyx.`,
  };
}

export default async function OrgDoraAnalyticsPage({ params }: DoraPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/analytics/dora`);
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

  // If user does not have owner or maintainer role, show restricted state
  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-background p-4 sm:p-8">
        <div className="mx-auto max-w-5xl space-y-6">
          <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              DORA Metrics &amp; Engineering Velocity
            </h1>
            <p className="text-muted-foreground text-sm">
              DORA metrics and incident tracking analytics are restricted to organization owners and
              maintainers.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // 3. Initial Server-Side Data Fetching (30-day default window)
  const defaultDays = 30;
  const endDate = new Date();
  endDate.setUTCHours(23, 59, 59, 999);

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - (defaultDays - 1));
  startDate.setUTCHours(0, 0, 0, 0);

  const initialData = await getDoraMetrics({
    orgId: org.id,
    startDate,
    endDate,
  });

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-4 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground text-sm">
            <span className="flex items-center gap-1.5">
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </span>
            <span aria-hidden="true">/</span>
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <BarChart3 className="size-4" />
              <span>Analytics</span>
            </span>
            <span aria-hidden="true">/</span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Flame className="size-4 text-primary" />
              <span>DORA Metrics</span>
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Executive DORA Metrics
              </h1>
              <p className="text-muted-foreground text-sm">
                Industry-standard DevOps Research and Assessment benchmarks measuring delivery
                throughput and operational stability.
              </p>
            </div>

            {/* Sub-nav Tabs */}
            <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1 text-xs">
              <a
                href={`/dashboard/${slug}/analytics`}
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground"
              >
                <Layers className="size-3.5" />
                <span>Overview</span>
              </a>
              <a
                href={`/dashboard/${slug}/analytics/dora`}
                className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground shadow-xs"
              >
                <Flame className="size-3.5" />
                <span>DORA Metrics</span>
              </a>
              <a
                href={`/dashboard/${slug}/analytics/quality`}
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground"
              >
                <GitPullRequest className="size-3.5" />
                <span>Code Quality</span>
              </a>
            </div>
          </div>
        </div>

        {/* Interactive Dashboard View */}
        <DoraDashboardView
          orgId={org.id}
          orgSlug={org.slug}
          initialSummary={initialData.summary}
          initialTimeSeries={initialData.timeSeries}
          initialRecentIncidents={initialData.recentIncidents}
        />
      </div>
    </div>
  );
}
