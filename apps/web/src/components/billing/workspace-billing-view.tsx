import { PLANS } from "@/lib/billing/plans";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ManageSubscriptionButton, PricingCards } from "./pricing-card";
import { UsageCard, type UsageCardProps } from "./usage-card";

/** Shows plan, usage and payment return feedback for the workspace. */
export function WorkspaceBillingView({
  success,
  canceled,
  canManageSubscription,
  failedOpen,
  ...usage
}: UsageCardProps & {
  success: boolean;
  canceled: boolean;
  canManageSubscription: boolean;
  failedOpen: boolean;
}) {
  const { currentPlan, orgId, isOwner } = usage;
  const currentPlanPricing = PLANS.find((plan) => plan.id === currentPlan);
  const isPaidPlan = currentPlan !== "free";
  return (
    <>
      {/* Stripe redirect result banners */}
      {success && (
        <Alert variant="success">
          <h2 className="font-semibold">Payment successful</h2>
          <AlertDescription>
            Subscription upgraded successfully! It may take a few moments for your new plan to be
            reflected here.
          </AlertDescription>
        </Alert>
      )}
      {canceled && (
        <Alert variant="warning">
          <h2 className="font-semibold">Checkout canceled</h2>
          <AlertDescription>
            No changes were made to your subscription. You can upgrade whenever you&apos;re ready.
          </AlertDescription>
        </Alert>
      )}

      {/* Current Plan Summary */}
      <Card variant="outline" className="bg-surface">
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
          {isOwner && isPaidPlan && canManageSubscription && (
            <ManageSubscriptionButton orgId={orgId} />
          )}
        </CardContent>
      </Card>

      {failedOpen && (
        <Alert variant="destructive">
          <h2 className="font-semibold">Could not load current usage</h2>
          <AlertDescription>Reload the page to try again.</AlertDescription>
        </Alert>
      )}
      <UsageCard {...usage} />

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
          <h2 className="text-section font-medium tracking-tight text-text">
            {isPaidPlan ? "Available plans" : "Upgrade your plan"}
          </h2>
          <p className="text-muted-foreground text-sm">
            {isPaidPlan
              ? "Your current tier is highlighted below."
              : "Unlock more repositories, reviews, and chat capacity with Pro."}
          </p>
        </div>
        <PricingCards currentPlan={currentPlan} orgId={orgId} isOwner={isOwner} />
      </div>
    </>
  );
}
