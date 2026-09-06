import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, orgs, orgMemberships } from "@/db";
import { getServerSession } from "@/lib/auth";
import { OnboardingWizard, type WizardOrg } from "@/components/onboarding/self-serve/wizard";

export const dynamic = "force-dynamic";

interface OnboardingPageProps {
  searchParams: Promise<{
    step?: string;
    orgId?: string;
  }>;
}

/**
 * Self-Serve Onboarding Page (Server Component, Task 170)
 *
 * Resume logic (drop-off safe, server-derived):
 * - No memberships → Step 1 (create organization).
 * - Has org (?orgId= preferred, else first membership) with
 *   onboardingCompleted → redirect to /dashboard/[slug].
 * - Has org without githubInstallationId → Step 2 (connect codebase).
 * - Has org with GitHub connected → Step 3 (select plan), ?step= honored
 *   within the valid range so refresh/back never skips ahead of reality.
 */
export default async function OnboardingPage({ searchParams }: OnboardingPageProps) {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in?callbackUrl=/onboarding");
  }

  const params = await searchParams;
  const requestedStep = Number.parseInt(params.step ?? "", 10);

  const memberships = await db
    .select({
      orgId: orgMemberships.orgId,
      role: orgMemberships.role,
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
      githubInstallationId: orgs.githubInstallationId,
      onboardingCompleted: orgs.onboardingCompleted,
    })
    .from(orgMemberships)
    .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
    .where(eq(orgMemberships.userId, session.user.id));

  if (!memberships || memberships.length === 0) {
    return (
      <OnboardingWizard
        initialStep={1}
        org={null}
        githubAppSlug={process.env.NEXT_PUBLIC_GITHUB_APP_SLUG}
      />
    );
  }

  const target =
    (params.orgId && memberships.find((m) => m.orgId === params.orgId)) || memberships[0];

  const org: WizardOrg = {
    id: target.id,
    name: target.name,
    slug: target.slug,
    githubInstallationId: target.githubInstallationId,
    onboardingCompleted: target.onboardingCompleted ?? false,
  };

  if (org.onboardingCompleted) {
    redirect(`/dashboard/${org.slug}`);
  }

  const githubLinked = Boolean(org.githubInstallationId?.trim());
  const validSteps = githubLinked ? [3, 4] : [2];
  const initialStep =
    Number.isInteger(requestedStep) && validSteps.includes(requestedStep)
      ? requestedStep
      : validSteps[0];

  return (
    <OnboardingWizard
      initialStep={initialStep}
      org={org}
      githubAppSlug={process.env.NEXT_PUBLIC_GITHUB_APP_SLUG}
    />
  );
}
