import { PageHeader } from "@/components/redesign/page-header";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { AnalyticsView } from "@/components/analytics/analytics-view";

export const dynamic = "force-dynamic";

interface RepoAnalyticsPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoAnalyticsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Analytics | ${slug} | DevOrbyx`,
    description: `Repository analytics for AI approval rates, review volume, and security health.`,
  };
}

/**
 * Task 103 companion — repo analytics dashboard. Any org member can view.
 */
export default async function RepoAnalyticsPage({ params }: RepoAnalyticsPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/analytics`);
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
    .select({ id: repos.id, fullName: repos.fullName, isActive: repos.isActive })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  return (
    <div className="min-w-0 px-4 py-6 sm:px-8">
      <div className="mx-auto min-w-0 max-w-6xl space-y-5">
        <PageHeader
          title="Repository Analytics"
          description="AI approval rates, review volume, and security health over time."
          action={!repo.isActive ? <Badge variant="destructive">Inactive</Badge> : undefined}
        />

        <AnalyticsView orgId={org.id} repoId={repo.id} />
      </div>
    </div>
  );
}
