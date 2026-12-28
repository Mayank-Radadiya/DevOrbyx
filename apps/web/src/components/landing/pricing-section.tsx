"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { SectionHeader } from "@/components/landing/section-header";
import { Surface } from "@/components/landing/surface";
import { useSectionEnter } from "@/lib/hooks/use-section-enter";

// The hero's focus ring, verbatim. Three links on this page, so the string is
// hoisted rather than repeated and left to drift.
const RING =
  "focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-ink";

export function PricingSection() {
  const { ref: sectionRef, enter } = useSectionEnter<HTMLElement>("dense");

  return (
    <section
      ref={sectionRef}
      id="pricing"
      className="wash-sunk scroll-mt-28 border-y border-white/[0.04] bg-ink-sunk py-24 lg:py-32"
    >
      <div className="mx-auto max-w-6xl px-6 lg:px-12">
        <motion.div {...enter(0)}>
          <SectionHeader align="center" title="Pay for what ships, not seats." />
        </motion.div>

        <motion.div {...enter(1)} className="mt-16 grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_1fr]">
          {/*
            Amber, not emerald. Emerald already means "a run was allowed" in
            the policy terminal, so tinting the recommended plan with it put two
            different meanings on one colour. Amber is the hero's ignition
            colour and the colour of the actual "Start building" button, so the
            featured plan now points at the same thing the hero does.
          */}
          <Surface signal="amber" tinted className="relative p-8 md:p-12">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-signal-amber/[0.09] to-transparent" />

            <div className="inline-flex items-center gap-1.5 rounded-full border border-signal-amber/25 bg-signal-amber/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.15em] text-signal-amber">
              Recommended
            </div>

            <h3 className="mt-4 text-2xl font-medium text-white">Pro</h3>

            <div className="mt-4 flex items-baseline gap-1">
              <span className="text-[3rem] font-light tracking-tight text-white tabular-nums">
                $20
              </span>
              <span className="text-sm text-white/40">/mo per repo</span>
            </div>

            <p className="mt-4 text-body leading-relaxed text-white/50">
              100 repos · BYOK (Bring Your Own Key) · Custom No-Go Zones · SSE telemetry feed ·
              Priority support
            </p>

            <Link
              href="/sign-in?plan=pro"
              className={`group/cta mt-8 flex h-12 w-full items-center justify-center gap-1.5 rounded-full border border-signal-amber/30 bg-signal-amber/10 text-[14px] font-medium text-signal-amber transition-colors duration-500 ease-out hover:bg-signal-amber/20 hover:text-amber-200 ${RING}`}
            >
              Start 14-day trial{" "}
              <ArrowRight className="size-4 transition-transform duration-300 ease-out group-hover/cta:translate-x-1" />
            </Link>
          </Surface>

          {/* Right column (stacked Free + Enterprise) */}
          <div className="space-y-6">
            <Surface signal="neutral" className="p-8">
              <h3 className="text-xl font-medium text-white">Free</h3>

              <div className="mt-2 text-[2.5rem] font-light tracking-tight text-white tabular-nums">
                $0
              </div>

              <p className="mt-3 text-sm leading-relaxed text-white/50">
                1 repo · 10 governed runs/mo · Standard blast radius caps
              </p>

              <Link
                href="/sign-in?plan=free"
                className={`mt-6 flex h-11 w-full items-center justify-center rounded-full border border-white/10 bg-white/5 text-[14px] text-white transition-colors duration-500 ease-out hover:bg-white/10 ${RING}`}
              >
                Connect a repo
              </Link>
            </Surface>

            <Surface signal="neutral" className="p-8">
              <h3 className="text-xl font-medium text-white">Enterprise</h3>

              {/*
                "Custom" is not a price, so it is not set in the price's type.
                The hero already uses Instrument Serif italic as its voice for
                the things a machine did not produce; a negotiated number is one
                of those, and it stops the word competing with `$0` above it.
              */}
              <div className="mt-2 font-serif text-[2rem] italic text-white/90">Custom</div>

              <p className="mt-3 text-sm leading-relaxed text-white/50">
                Unlimited scale · VPC/on-prem deploy · SSO/SAML · Audit log export · SLA
              </p>

              <Link
                href="mailto:eng@devorbyx.io"
                className={`mt-6 flex h-11 w-full items-center justify-center rounded-full border border-white/10 bg-white/5 text-[14px] text-white transition-colors duration-500 ease-out hover:bg-white/10 ${RING}`}
              >
                Talk to engineering
              </Link>
            </Surface>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
