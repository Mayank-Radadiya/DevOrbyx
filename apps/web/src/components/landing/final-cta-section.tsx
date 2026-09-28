"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { WaitlistForm } from "@/components/landing/waitlist-form";
import { SectionHeader } from "@/components/landing/section-header";
import { useSectionEnter } from "@/lib/hooks/use-section-enter";

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

export function FinalCtaSection() {
  const { ref: sectionRef, enter } = useSectionEnter<HTMLElement>("statement");

  return (
    <section ref={sectionRef} className="bg-ink py-24 lg:py-36">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        {/*
          The page's one moment of warmth, so it gets the hero's own devices
          rather than a new vocabulary: the 72px lattice (`.hairline-grid-dark`,
          re-centred for a box), the amber ember, and the grain — which is
          `.signin-noise`, the hero's grain overlay under its original name.
          None of these are new; the previous version had a bare, hard-edged
          inline grid and no warmth at all.
        */}
        <motion.div
          {...enter(0)}
          className="relative mx-auto max-w-4xl overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02] px-8 py-20 text-center sm:py-28"
        >
          <div className="hairline-grid-dark pointer-events-none absolute inset-0" />
          <div className="hero-ember pointer-events-none absolute inset-0" />
          <div className="signin-noise pointer-events-none absolute inset-0" />

          <div className="relative">
            <SectionHeader
              align="center"
              title={
                <>
                  Put your agents{" "}
                  <span className="font-serif font-normal italic text-white/70">on rails.</span>
                </>
              }
              lede="Connect your first repo in under five minutes."
            />

            <div className="mx-auto mt-8 max-w-md">
              {/* B6: this used to report as `hero_banner`, identical to the
                  hero's own form, so the two CTAs were indistinguishable in
                  analytics. */}
              <WaitlistForm
                source="final_cta"
                inputClassName="border-white/10 bg-white/5 text-white placeholder:text-white/40"
              />
            </div>

            <div className="mt-4">
              <Link
                href={docsUrl}
                className="rounded-sm text-sm text-white/40 transition-colors duration-500 ease-out hover:text-white/60 focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-ink"
              >
                Read the docs →
              </Link>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
