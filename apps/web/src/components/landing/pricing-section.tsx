"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Reveal } from "@/components/landing/reveal";
import { Button } from "@/components/ui/button";

export function PricingSection() {
  return (
    <section id="pricing" className="bg-[#0d0b0f] py-28 lg:py-36 border-b border-white/5">
      <div className="max-w-6xl mx-auto px-6 lg:px-12">
        <Reveal>
          <h2 className="text-[clamp(2rem,4vw,3.5rem)] font-light tracking-[-0.02em] leading-[1.08] text-white text-center">
            Pay for what ships, not seats.
          </h2>
        </Reveal>

        <Reveal delay={0.1}>
          <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr] gap-6 mt-16">
            {/* Featured Pro card */}
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.02] p-8 md:p-12 relative overflow-hidden">
              <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-emerald-500/40 to-transparent" />

              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 font-mono text-[10px] tracking-[0.1em] uppercase text-emerald-400">
                Recommended
              </div>

              <h3 className="text-2xl font-medium text-white mt-4">Pro</h3>

              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-[3rem] font-light tracking-tight text-white">$20</span>
                <span className="text-white/40 text-sm">/mo per repo</span>
              </div>

              <p className="text-[15px] text-white/50 mt-4 leading-relaxed">
                100 repos · BYOK (Bring Your Own Key) · Custom No-Go Zones · SSE telemetry feed ·
                Priority support
              </p>

              <Button
                render={<Link href="/sign-in?plan=pro" />}
                className="mt-8 w-full rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200 transition-colors h-12 text-[14px] font-medium"
              >
                Start 14-day trial <ArrowRight className="size-4" />
              </Button>
            </div>

            {/* Right column (stacked Free + Enterprise) */}
            <div className="space-y-6">
              {/* Free card */}
              <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-8">
                <h3 className="text-xl font-medium text-white">Free</h3>

                <div className="text-[2.5rem] font-light tracking-tight text-white mt-2">$0</div>

                <p className="text-sm text-white/50 mt-3">
                  1 repo · 10 governed runs/mo · Standard blast radius caps
                </p>

                <Button
                  variant="outline"
                  render={<Link href="/sign-in?plan=free" />}
                  className="mt-6 w-full rounded-full border-white/10 bg-white/5 text-white hover:bg-white/10 transition-colors h-11 text-[14px]"
                >
                  Connect a repo
                </Button>
              </div>

              {/* Enterprise card */}
              <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-8">
                <h3 className="text-xl font-medium text-white">Enterprise</h3>

                <div className="text-[2.5rem] font-light tracking-tight text-white mt-2">
                  Custom
                </div>

                <p className="text-sm text-white/50 mt-3">
                  Unlimited scale · VPC/on-prem deploy · SSO/SAML · Audit log export · SLA
                </p>

                <Button
                  variant="outline"
                  render={<Link href="mailto:eng@devorbyx.io" />}
                  className="mt-6 w-full rounded-full border-white/10 bg-white/5 text-white hover:bg-white/10 transition-colors h-11 text-[14px]"
                >
                  Talk to engineering
                </Button>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
