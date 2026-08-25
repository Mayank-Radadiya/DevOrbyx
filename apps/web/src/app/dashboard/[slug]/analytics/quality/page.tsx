import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { BarChart3, Building2, Flame, GitPullRequest, Layers } from "lucide-react";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { getQualityMetrics } from "@/lib/quality";
import { QualityDashboardView } from "@/components/analytics/quality-dashboard-view";

export const dynamic = "force-dynamic";

interface QualityPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: QualityPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Code Quality | ${slug} | DevOrbit`,
    description: `Code quality and tech-debt analytics (PR size, review turnaround, revert churn) for ${slug} on DevOrbit.`,
  };
}

export default async function OrgQualityAnalyticsPage({ params }: QualityPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/analytics/quality`);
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

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-background p-4 sm:p-8">
        <div className="mx-auto max-w-5xl space-y-6">
          <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Code Quality &amp; Tech Debt Analytics
            </h1>
            <p className="text-muted-foreground text-sm">
              Code quality and tech-debt analytics are restricted to organization owners and
              maintainers.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // 3. Initial Server-Side Data Fetching (30-day default window)
  const initialData = await getQualityMetrics({ orgId: org.id });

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
              <GitPullRequest className="size-4 text-primary" />
              <span>Code Quality</span>
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Code Quality &amp; Tech Debt
              </h1>
              <p className="text-muted-foreground text-sm">
                Pull request size, review turnaround and revert churn across all repositories —
                signals for review hygiene and tech-debt accumulation.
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
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground"
              >
                <Flame className="size-3.5" />
                <span>DORA Metrics</span>
              </a>
              <a
                href={`/dashboard/${slug}/analytics/quality`}
                className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground shadow-xs"
              >
                <GitPullRequest className="size-3.5" />
                <span>Code Quality</span>
              </a>
            </div>
          </div>
        </div>

        {/* Interactive Dashboard View */}
        <QualityDashboardView
          orgId={org.id}
          initialSummary={initialData.summary}
          initialScatter={initialData.scatter}
        />
      </div>
    </div>
  );
}
