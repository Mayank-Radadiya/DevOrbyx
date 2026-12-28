import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { getQualityMetrics } from "@/lib/quality";
import { QualityDashboardView } from "@/components/analytics/quality-dashboard-view";

import { AnalyticsHeader } from "../analytics-header";

export const dynamic = "force-dynamic";

interface QualityPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Builds the metadata for workspace quality analytics. */
export async function generateMetadata({ params }: QualityPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Code Quality | ${slug} | DevOrbyx`,
    description: `Code quality and tech-debt analytics (PR size, review turnaround, revert churn) for ${slug} on DevOrbyx.`,
  };
}

/** Checks workspace access and loads the quality analytics view. */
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
      <AnalyticsHeader
        section="quality"
        slug={slug}
        organization={org.name}
        title="Code quality and tech debt"
        description="Code quality and tech-debt analytics are restricted to organization owners and maintainers."
        restricted
      />
    );
  }

  // 3. Initial Server-Side Data Fetching (30-day default window)
  const initialData = await getQualityMetrics({ orgId: org.id });

  return (
    <>
      <AnalyticsHeader
        section="quality"
        slug={slug}
        organization={org.name}
        title="Code quality and tech debt"
        description="Track pull request size, review turnaround, and reverts across your repositories."
      />

      {/* Interactive Dashboard View */}
      <QualityDashboardView
        orgId={org.id}
        initialSummary={initialData.summary}
        initialScatter={initialData.scatter}
      />
    </>
  );
}
