import type { ReactNode } from "react";
import Link from "next/link";
import { RunTrack } from "@/components/redesign/run-track";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { WaitlistForm } from "@/components/marketing/waitlist-form";

/** Pairs the product introduction with an inspectable, synthetic run. */
export function Hero({
  waitlist = <WaitlistForm source="hero_banner" compact />,
}: { waitlist?: ReactNode } = {}) {
  return (
    <section
      aria-labelledby="hero-title"
      className="mx-auto grid max-w-[79rem] items-start gap-2 px-4 pt-1 pb-12 sm:gap-8 sm:px-6 sm:pt-10 min-[52rem]:grid-cols-[minmax(0,53fr)_minmax(0,57fr)] min-[52rem]:pt-14 min-[52rem]:pb-16 lg:gap-12 xl:gap-14 xl:px-8"
    >
      <div className="min-w-0 min-[52rem]:pt-12 xl:pt-20">
        <Badge variant="secondary">Now in early access</Badge>
        <h1
          id="hero-title"
          className="mt-1 text-[clamp(1.875rem,9.6vw,2.25rem)]/[1.06] font-medium tracking-display sm:mt-4 sm:text-hero-sm min-[64rem]:text-hero-md min-[74rem]:text-hero-lg"
        >
          <span className="block">AI agents write code.</span>{" "}
          <span className="block">
            Your team writes <span className="whitespace-nowrap">the rules.</span>
          </span>
        </h1>
        <p className="mt-1 max-w-[36ch] text-body text-pretty text-text-muted sm:mt-5">
          Decide who can dispatch an agent, which files it can change, and what it can spend.
        </p>
        <div className="mt-2 flex flex-wrap gap-2 sm:mt-6">
          <Button render={<Link href="/sign-in" />} className="min-h-11 px-4 text-ui">
            Start building
          </Button>
          <Button
            variant="ghost"
            render={<Link href="#how-it-works" />}
            className="min-h-11 px-3 text-ui text-text-muted hover:text-text"
          >
            Watch the governance loop
          </Button>
        </div>
        <div className="mt-1 max-w-xs sm:mt-5">{waitlist}</div>
      </div>

      <Card id="run-track" className="min-w-0 scroll-mt-24 bg-panel px-3 py-1 sm:p-5">
        <div className="mb-1 flex flex-wrap items-baseline gap-x-2 sm:mb-3 sm:block sm:space-y-1">
          <h2 className="text-section font-medium tracking-tight">Run Track</h2>
          <p className="text-caption text-text-muted">Synthetic preview · One workspace</p>
        </div>
        <RunTrack
          mode="simulation"
          className="gap-0 rounded-none border-0 p-0 shadow-none max-[22rem]:[&_fieldset>div]:grid max-[22rem]:[&_fieldset>div]:grid-cols-2 max-sm:[&>div]:pb-0 sm:gap-3"
        />
      </Card>
    </section>
  );
}
