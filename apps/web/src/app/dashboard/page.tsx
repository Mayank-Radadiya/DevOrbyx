import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, orgs, orgMemberships } from "@/db";
import { getServerSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Root Dashboard Page (Server Component)
 *
 * Implements onboarding routing logic:
 * 1. Checks user authentication state (redirects to /sign-in if unauthenticated).
 * 2. Fetches the user's organization memberships from the database.
 * 3. If the user has 0 organizations, redirects to /onboarding (self-serve wizard, Task 170;
 *    supersedes Task 39's /dashboard/new, which remains available as a standalone page).
 * 4. If the user has >= 1 organizations, seamlessly routes to /dashboard/[first-org-slug].
 */
export default async function DashboardPage() {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in?callbackUrl=/dashboard");
  }

  const userOrgs = await db
    .select({
      id: orgs.id,
      slug: orgs.slug,
    })
    .from(orgMemberships)
    .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
    .where(eq(orgMemberships.userId, session.user.id))
    .limit(1);

  if (!userOrgs || userOrgs.length === 0) {
    redirect("/onboarding");
  }

  redirect(`/dashboard/${userOrgs[0].slug}`);
}
