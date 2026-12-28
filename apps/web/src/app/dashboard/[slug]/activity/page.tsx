import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { Activity, Building2 } from "lucide-react";
import { db, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActivityFeed } from "@/components/activity/activity-feed";

export const dynamic = "force-dynamic";

interface ActivityPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: ActivityPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Activity | ${slug} | DevOrbyx`,
    description: `The historical ledger of AI actions (PR reviews, issue triage) across ${slug} on DevOrbyx.`,
  };
}

export default async function OrgActivityPage({ params }: ActivityPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/activity`);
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

  // 2. Require membership — every role (viewer and up) can read the activity ledger
  const [userMembership] = await db
    .select({
      role: orgMemberships.role,
    })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  // Membership is the only gate — every role (viewer and up) may read the ledger.
  if (!userMembership) {
    redirect("/dashboard");
  }

  // 3. Active repositories populate the repo filter dropdown (server-fetched,
  // same data the repos listing API exposes to viewers)
  const activeRepos = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
    })
    .from(repos)
    .where(and(eq(repos.orgId, org.id), eq(repos.isActive, true)))
    .orderBy(asc(repos.fullName));

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground text-sm">
            <span className="flex items-center gap-1.5">
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </span>
            <span aria-hidden="true">/</span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Activity className="size-4" />
              <span>Activity</span>
            </span>
          </div>

          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">AI Activity Feed</h1>
            <p className="text-muted-foreground text-sm">
              A chronological ledger of every action the Project Brain has taken across {org.name}
              &apos;s repositories.
            </p>
          </div>
        </div>

        <Card className="border-border/80 shadow-sm">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg font-semibold">Recent AI Actions</CardTitle>
            <CardDescription>
              PR reviews and issue triage recorded automatically when the Project Brain acts on
              GitHub. Open an entry on GitHub to see its full context.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActivityFeed orgId={org.id} orgSlug={org.slug} repos={activeRepos} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
