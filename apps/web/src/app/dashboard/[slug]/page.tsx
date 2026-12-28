import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, repos, runs, issues } from "@/db";
import { getServerSession } from "@/lib/auth";
import { OrgOverviewView } from "@/components/dashboard/org-overview-view";
import { Building2 } from "lucide-react";

export const dynamic = "force-dynamic";

type DashboardSlugPageProps = {
  params: Promise<{
    slug: string;
  }>;
};

export async function generateMetadata({ params }: DashboardSlugPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `${slug} | DevOrbyx Dashboard`,
    description: `Workspace overview for ${slug} on DevOrbyx.`,
  };
}

export default async function OrgDashboardPage({ params }: DashboardSlugPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}`);
  }

  const [org] = await db
    .select({ id: orgs.id, name: orgs.name })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) notFound();

  const [membership] = await db
    .select({ id: orgMemberships.id })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!membership) redirect("/dashboard");

  // Task 119: activated repos (with ingestion status) + last 10 runs org-wide.
  const activatedRepos = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
      ingestionStatus: repos.ingestionStatus,
    })
    .from(repos)
    .where(and(eq(repos.orgId, org.id), eq(repos.isActive, true)))
    .orderBy(desc(repos.updatedAt))
    .limit(20);

  const recentRuns = await db
    .select({
      id: runs.id,
      status: runs.status,
      createdAt: runs.createdAt,
      repoId: runs.repoId,
      issueTitle: issues.title,
    })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .leftJoin(issues, eq(runs.issueId, issues.id))
    // Active repos only: every row then links to a reachable run page.
    .where(and(eq(repos.orgId, org.id), eq(repos.isActive, true)))
    .orderBy(desc(runs.createdAt))
    .limit(10);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-6">
      <div className="flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Building2 className="size-5" />
        </span>
        <div>
          <h1 className="text-xl font-semibold tracking-tight" data-testid="overview-org-name">
            {org.name}
          </h1>
          <p className="text-sm text-muted-foreground">Workspace overview</p>
        </div>
      </div>

      <OrgOverviewView
        orgId={org.id}
        slug={slug}
        activatedRepos={activatedRepos}
        recentRuns={recentRuns.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))}
      />
    </div>
  );
}
