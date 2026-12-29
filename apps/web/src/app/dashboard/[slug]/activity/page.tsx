import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { ActivityFeed } from "@/components/activity/activity-feed";

export const dynamic = "force-dynamic";

interface ActivityPageProps {
  params: Promise<{
    slug: string;
  }>;
}

/** Names the workspace activity page in the browser and search metadata. */
export async function generateMetadata({ params }: ActivityPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Activity | ${slug} | DevOrbyx`,
    description: `The historical ledger of AI actions (PR reviews, issue triage) across ${slug} on DevOrbyx.`,
  };
}

/** Loads repository filter options after confirming workspace membership. */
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
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="space-y-2 border-b border-border pb-6">
        <p className="text-sm text-muted-foreground wrap-anywhere">{org.name}</p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">AI activity feed</h1>
        <p className="max-w-prose text-sm text-muted-foreground">
          Browse pull request reviews and issue triage recorded by the Project Brain.
        </p>
      </header>
      <ActivityFeed orgId={org.id} orgSlug={org.slug} repos={activeRepos} />
    </div>
  );
}
