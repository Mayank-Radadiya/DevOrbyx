import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { OnboardingView } from "@/components/onboarding/onboarding-view";

export const dynamic = "force-dynamic";

interface OnboardingStepPageProps {
  params: Promise<{
    slug: string;
    step: string;
  }>;
}

export async function generateMetadata({ params }: OnboardingStepPageProps): Promise<Metadata> {
  const { slug, step } = await params;
  return {
    title: `Getting Started (${step}) | ${slug} | DevOrbyx`,
    description: `Guided onboarding step for ${slug} on DevOrbyx.`,
  };
}

export default async function OnboardingStepPage({ params }: OnboardingStepPageProps) {
  const { slug, step } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/onboarding/${step}`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
      githubInstallationId: orgs.githubInstallationId,
      onboardingCompleted: orgs.onboardingCompleted,
      createdAt: orgs.createdAt,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. The Bypass Guard: If onboarding is already completed, redirect directly to dashboard
  if (org.onboardingCompleted) {
    redirect(`/dashboard/${slug}`);
  }

  // 3. Check membership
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

  // Extract number from "step-1", "step-2", "1", "2"
  let initialStep = 1;
  const match = step.match(/\d+/);
  if (match) {
    initialStep = parseInt(match[0], 10) || 1;
  }

  return (
    <OnboardingView
      org={{
        id: org.id,
        name: org.name,
        slug: org.slug,
        githubInstallationId: org.githubInstallationId,
        onboardingCompleted: org.onboardingCompleted,
      }}
      userRole={currentUserRole}
      initialStep={initialStep}
    />
  );
}
