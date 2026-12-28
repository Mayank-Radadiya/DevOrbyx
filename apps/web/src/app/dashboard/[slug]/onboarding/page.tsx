import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { OnboardingView } from "@/components/onboarding/onboarding-view";

export const dynamic = "force-dynamic";

interface OnboardingPageProps {
  params: Promise<{
    slug: string;
  }>;
  searchParams?: Promise<{
    step?: string;
  }>;
}

export async function generateMetadata({ params }: OnboardingPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Getting Started | ${slug} | DevOrbyx`,
    description: `Guided onboarding and repository setup for ${slug} on DevOrbyx.`,
  };
}

export default async function OnboardingPage({ params, searchParams }: OnboardingPageProps) {
  const { slug } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/onboarding`);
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

  // 2. The Bypass Guard: If onboarding is already completed, redirect to main dashboard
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
  const initialStep = resolvedSearchParams?.step ? parseInt(resolvedSearchParams.step, 10) || 1 : 1;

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
