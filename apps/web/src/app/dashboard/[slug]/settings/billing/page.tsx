import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { CreditCard, Settings, Building2, ChevronRight } from "lucide-react";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { PLANS, type PlanTier } from "@/lib/billing/plans";
import { getOrgUsage, getNextBillingCycleReset } from "@/lib/billing/usage";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ManageSubscriptionButton, PricingCards } from "@/components/billing/pricing-card";
import { UsageCard } from "@/components/billing/usage-card";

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
    title: `Billing | ${slug} | DevOrbit`,
    description: `Manage the subscription plan and billing details for ${slug} on DevOrbit.`,
  };
}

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
  const { usage, limits } = await getOrgUsage(org.id);
  const resetDate = getNextBillingCycleReset(usage?.billingCycleStart ?? new Date());

  // Unknown/missing plan values fall back to free
  const currentPlan: PlanTier =
    org.plan && PLANS.some((p) => p.id === org.plan) ? (org.plan as PlanTier) : "free";
  const currentPlanPricing = PLANS.find((p) => p.id === currentPlan);
  const isPaidPlan = currentPlan !== "free";
  // ponytail: past_due badge deferred until Task 73 webhook adds a billing_status
  // column to persist subscription state; render it here once available.

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Breadcrumb & Navigation Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <Link
              href={`/dashboard/${org.slug}`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Settings className="size-4" />
              <span>Settings</span>
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <CreditCard className="size-4 text-primary" />
              <span>Billing</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
                <span>Billing &amp; Subscription</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {org.slug}
                </Badge>
              </h1>
              <p className="max-w-2xl text-muted-foreground text-sm">
                Review your active subscription tier and manage payment details through Stripe.
              </p>
            </div>
          </div>
        </div>

        {/* Stripe redirect result banners */}
        {success === "true" && (
          <Alert variant="success">
            <AlertTitle>Payment successful</AlertTitle>
            <AlertDescription>
              Subscription upgraded successfully! It may take a few moments for your new plan to be
              reflected here.
            </AlertDescription>
          </Alert>
        )}
        {canceled === "true" && (
          <Alert variant="warning">
            <AlertTitle>Checkout canceled</AlertTitle>
            <AlertDescription>
              No changes were made to your subscription. You can upgrade whenever you&apos;re ready.
            </AlertDescription>
          </Alert>
        )}

        {/* Current Plan Summary */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Current Plan</CardTitle>
              <Badge variant={isPaidPlan ? "success" : "secondary"}>
                {currentPlanPricing?.name ?? "Free"}
              </Badge>
            </div>
            <CardDescription>{currentPlanPricing?.description}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl font-bold tracking-tight text-foreground">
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

        {/* Usage This Cycle */}
        <UsageCard
          orgId={org.id}
          isOwner={isOwner}
          currentPlan={currentPlan}
          activeRepos={usage?.activeRepos ?? 0}
          monthlyPrReviews={usage?.monthlyPrReviews ?? 0}
          monthlyChatQueries={usage?.monthlyChatQueries ?? 0}
          limits={limits}
          resetDate={resetDate}
        />

        {!isOwner && (
          <Alert variant="info">
            <AlertTitle>Read-only view</AlertTitle>
            <AlertDescription>
              Only organization owners can manage billing for this workspace.
            </AlertDescription>
          </Alert>
        )}

        {/* Available Plans */}
        <div className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              {isPaidPlan ? "Available Plans" : "Upgrade Your Plan"}
            </h2>
            <p className="text-muted-foreground text-sm">
              {isPaidPlan
                ? "Your current tier is highlighted below."
                : "Unlock more repositories, reviews, and chat capacity with Pro."}
            </p>
          </div>
          <PricingCards currentPlan={currentPlan} orgId={org.id} isOwner={isOwner} />
        </div>
      </div>
    </div>
  );
}
