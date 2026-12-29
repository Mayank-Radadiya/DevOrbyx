import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { getDoraMetrics } from "@/lib/dora";
import { DoraDashboardView } from "@/components/analytics/dora-dashboard-view";

import { AnalyticsHeader } from "../analytics-header";

export const dynamic = "force-dynamic";

interface DoraPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Builds the metadata for workspace dora analytics. */
export async function generateMetadata({ params }: DoraPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `DORA Metrics | ${slug} | DevOrbyx`,
    description: `Executive DORA Metrics (Deployment Frequency, Lead Time, Change Failure Rate, MTTR) for ${slug} on DevOrbyx.`,
  };
}

/** Checks workspace access and loads the dora analytics view. */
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
      <AnalyticsHeader
        section="dora"
        slug={slug}
        organization={org.name}
        title="DORA metrics"
        description="DORA metrics and incident tracking analytics are restricted to organization owners and maintainers."
        restricted
      />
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
    <>
      <AnalyticsHeader
        section="dora"
        slug={slug}
        organization={org.name}
        title="DORA metrics"
        description="Track deployments, lead time, change failures, and recovery across production environments."
      />

      {/* Interactive Dashboard View */}
      <DoraDashboardView
        orgId={org.id}
        orgSlug={org.slug}
        initialSummary={initialData.summary}
        initialTimeSeries={initialData.timeSeries}
        initialRecentIncidents={initialData.recentIncidents}
      />
    </>
  );
}
