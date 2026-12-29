import { PricingComparison } from "@/app/pricing/pricing-comparison";
import { PricingContent } from "@/app/pricing/pricing-content";
import { PricingView } from "@/app/pricing/pricing-view";
import { GitHubSignInAction, SignInView } from "@/app/sign-in/sign-in-view";
import { LandingView } from "@/components/landing/landing-view";
import { WaitlistFormView } from "@/components/marketing/waitlist-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";

interface FixtureProps {
  state: string;
}

/** Seeds the landing form, pending submission, receipt, and retry states without a request. */
export function LandingFixture({ state }: FixtureProps) {
  const waitlist = {
    busy: state === "loading",
    done: state === "populated",
    defaultEmail: state === "loading" || state === "error" ? "reviewer@orchard.example" : "",
    serverError: state === "error" ? "A network error occurred. Please try again." : undefined,
  };

  return (
    <LandingView
      heroWaitlist={<WaitlistFormView {...waitlist} compact />}
      finalWaitlist={<WaitlistFormView {...waitlist} />}
    />
  );
}

function PricingComparisonState({ state }: FixtureProps) {
  if (state === "loading") {
    return (
      <div className="space-y-3 rounded-xl border border-hairline bg-panel p-4">
        <p role="status" className="text-ui text-text-muted">
          Loading plan comparison…
        </p>
        <div aria-hidden="true" className="divide-y divide-hairline">
          {[1, 2, 3, 4, 5, 6, 7].map((row) => (
            <div key={row} className="grid grid-cols-4 gap-3 py-4">
              <span className="h-3 rounded-sm bg-surface" />
              <span className="mx-auto h-3 w-1/2 rounded-sm bg-surface" />
              <span className="mx-auto h-3 w-1/2 rounded-sm bg-surface" />
              <span className="mx-auto h-3 w-1/2 rounded-sm bg-surface" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (state === "empty") {
    return (
      <EmptyState
        className="rounded-xl border border-hairline bg-panel"
        heading="h3"
        title="No features to compare"
        description="Choose a plan from the cards above."
      />
    );
  }

  if (state === "error") {
    return (
      <Alert variant="destructive" className="border-hairline bg-tint-danger">
        <p className="font-medium">Couldn’t load the plan comparison</p>
        <AlertDescription className="mt-1">
          You can still choose a plan from the cards above.
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}

/** Seeds the billing display and comparison states while preserving the plan links. */
export function PricingFixture({ state }: FixtureProps) {
  const populated = state === "populated";

  return (
    <PricingContent
      plans={<PricingView initialInterval={populated ? "yearly" : "monthly"} />}
      comparison={
        <PricingComparison>
          {populated ? undefined : <PricingComparisonState state={state} />}
        </PricingComparison>
      }
    />
  );
}

/** Previews the signed-out, pending, authorized, and provider error presentations. */
export function SignInFixture({ state }: FixtureProps) {
  return (
    <SignInView>
      <GitHubSignInAction
        authStatus={state === "loading" ? "loading" : state === "populated" ? "success" : "idle"}
        authError={state === "error" ? "OAuthCallback" : undefined}
      />
    </SignInView>
  );
}
