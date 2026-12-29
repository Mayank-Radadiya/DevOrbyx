import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { ActivityView } from "@/components/activity/activity-view";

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
    title: `Activity | ${slug}`,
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

  return <ActivityView orgId={org.id} orgSlug={org.slug} organization={org.name} repos={activeRepos} />;
}
