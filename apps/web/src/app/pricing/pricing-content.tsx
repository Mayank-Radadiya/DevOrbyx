import type { ReactNode } from "react";
import { PublicFooter } from "@/components/marketing/public-footer";
import { PublicHeader } from "@/components/marketing/public-header";
import { PricingComparison } from "./pricing-comparison";
import { PricingFaq } from "./pricing-faq";
import { PricingView } from "./pricing-view";

interface PricingContentProps {
  plans?: ReactNode;
  comparison?: ReactNode;
}

/** Composes the public pricing page around the plan chooser and comparison. */
export function PricingContent({
  plans = <PricingView />,
  comparison = <PricingComparison />,
}: PricingContentProps = {}) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text">
      <a
        href="#pricing-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-2 focus:z-[60] focus:rounded-lg focus:bg-bg focus:px-4 focus:py-2"
      >
        Skip to main content
      </a>
      <PublicHeader />
      <div
        id="pricing-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[79rem] flex-1 scroll-mt-16 space-y-8 px-4 py-10 sm:px-6 sm:py-14 lg:space-y-12 xl:px-8"
      >
        {plans}
        {comparison}
        <PricingFaq />
      </div>
      <PublicFooter />
    </div>
  );
}
