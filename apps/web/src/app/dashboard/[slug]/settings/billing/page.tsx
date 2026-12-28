import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { PLANS, type PlanTier } from "@/lib/billing/plans";
import { getOrgUsage, getNextBillingCycleReset } from "@/lib/billing/usage";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ManageSubscriptionButton, PricingCards } from "@/components/billing/pricing-card";
import { UsageCard } from "@/components/billing/usage-card";
import { BillingSettingsFrame } from "@/components/settings/billing-settings-frame";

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
    title: `Billing | ${slug} | DevOrbyx`,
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
  const currentPlanPricing = PLANS.find((p) => p.id === currentPlan);
  const isPaidPlan = currentPlan !== "free";
  // ponytail: past_due badge deferred until Task 73 webhook adds a billing_status
  // column to persist subscription state; render it here once available.

  return (
    <BillingSettingsFrame
      title="Billing & Subscription"
      description="Review your subscription and manage payment details through Stripe."
      breadcrumb={{ org, current: "Billing" }}
    >
      {/* Stripe redirect result banners */}
      {success === "true" && (
        <Alert variant="success">
          <h2 className="font-semibold">Payment successful</h2>
          <AlertDescription>
            Subscription upgraded successfully! It may take a few moments for your new plan to be
            reflected here.
          </AlertDescription>
        </Alert>
      )}
      {canceled === "true" && (
        <Alert variant="warning">
          <h2 className="font-semibold">Checkout canceled</h2>
          <AlertDescription>
            No changes were made to your subscription. You can upgrade whenever you&apos;re ready.
          </AlertDescription>
        </Alert>
      )}

      {/* Current Plan Summary */}
      <Card className="bg-surface">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle role="heading" aria-level={2}>
              Current Plan
            </CardTitle>
            <Badge variant={isPaidPlan ? "success" : "secondary"}>
              {currentPlanPricing?.name ?? "Free"}
            </Badge>
          </div>
          <CardDescription>{currentPlanPricing?.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-baseline gap-1.5">
            <span className="text-display font-semibold tabular-nums tracking-tight text-foreground">
              {currentPlan === "enterprise"
                ? "Custom"
                : currentPlanPricing?.monthlyPrice == null
                  ? "$0"
                  : `$${currentPlanPricing.monthlyPrice}`}
            </span>
            <span className="text-muted-foreground text-sm">
              {currentPlan === "enterprise" ? "contact sales" : "/ month"}
            </span>
          </div>
          {isOwner && isPaidPlan && org.stripeCustomerId && (
            <ManageSubscriptionButton orgId={org.id} />
          )}
        </CardContent>
      </Card>

      {failedOpen && (
        <Alert variant="destructive">
          <h2 className="font-semibold">Could not load current usage</h2>
          <AlertDescription>Reload the page to try again.</AlertDescription>
        </Alert>
      )}
      <UsageCard
        orgId={org.id}
        isOwner={isOwner}
        currentPlan={currentPlan}
        activeRepos={usage?.activeRepos ?? 0}
        monthlyPrReviews={usage?.monthlyPrReviews ?? 0}
        monthlyChatQueries={usage?.monthlyChatQueries ?? 0}
        limits={limits}
        resetDate={resetDate}
        hasUsageRecord={Boolean(usage || failedOpen)}
      />

      {!isOwner && (
        <Alert variant="info">
          <h2 className="font-semibold">Read-only view</h2>
          <AlertDescription>
            Only organization owners can manage billing for this workspace.
          </AlertDescription>
        </Alert>
      )}

      {/* Available Plans */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            {isPaidPlan ? "Available plans" : "Upgrade your plan"}
          </h2>
          <p className="text-muted-foreground text-sm">
            {isPaidPlan
              ? "Your current tier is highlighted below."
              : "Unlock more repositories, reviews, and chat capacity with Pro."}
          </p>
        </div>
        <PricingCards currentPlan={currentPlan} orgId={org.id} isOwner={isOwner} />
      </div>
    </BillingSettingsFrame>
  );
}
