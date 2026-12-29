import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { PLANS, type PlanTier } from "@/lib/billing/plans";
import { getOrgUsage, getNextBillingCycleReset } from "@/lib/billing/usage";
import { WorkspaceBillingView } from "@/components/billing/workspace-billing-view";
import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";

export const dynamic = "force-dynamic";

interface BillingSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
  searchParams: Promise<{
    success?: string;
    canceled?: string;
  }>;
}

export async function generateMetadata({ params }: BillingSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Billing | ${slug}`,
    description: `Manage the subscription plan and billing details for ${slug} on DevOrbyx.`,
  };
}

/** Shows the workspace subscription, usage and eligible Stripe actions. */
export default async function BillingSettingsPage({
  params,
  searchParams,
}: BillingSettingsPageProps) {
  const [{ slug }, { success, canceled }] = await Promise.all([params, searchParams]);
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/billing`);
  }

  // 1. Fetch organization details including billing state
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
      plan: orgs.plan,
      stripeCustomerId: orgs.stripeCustomerId,
      createdAt: orgs.createdAt,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Check current user's membership and active role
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
  const isOwner = currentUserRole === "owner";

  // 3. Load metered usage + plan limits for the usage dashboard.
  // Missing org_usage rows (fresh orgs) degrade to zeroed counters via getOrgUsage.
  const { usage, limits, failedOpen } = await getOrgUsage(org.id);
  const resetDate = getNextBillingCycleReset(usage?.billingCycleStart ?? new Date());

  // Unknown/missing plan values fall back to free
  const currentPlan: PlanTier =
    org.plan && PLANS.some((p) => p.id === org.plan) ? (org.plan as PlanTier) : "free";
  return (
    <WorkspaceSettingsFrame org={org} path="billing" role={currentUserRole}>
      <WorkspaceBillingView
        orgId={org.id}
        isOwner={isOwner}
        currentPlan={currentPlan}
        activeRepos={usage?.activeRepos ?? 0}
        monthlyPrReviews={usage?.monthlyPrReviews ?? 0}
        monthlyChatQueries={usage?.monthlyChatQueries ?? 0}
        limits={limits}
        resetDate={resetDate}
        hasUsageRecord={Boolean(usage || failedOpen)}
        success={success === "true"}
        canceled={canceled === "true"}
        canManageSubscription={Boolean(org.stripeCustomerId)}
        failedOpen={Boolean(failedOpen)}
      />
    </WorkspaceSettingsFrame>
  );
}
