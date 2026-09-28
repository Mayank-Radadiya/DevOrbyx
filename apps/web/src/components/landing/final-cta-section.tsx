"use client";

import { Reveal } from "@/components/landing/reveal";
import { WaitlistForm } from "@/components/landing/waitlist-form";
import Link from "next/link";

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

export function FinalCtaSection() {
  return (
    <section className="bg-[#0d0b0f] py-28 lg:py-36">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <Reveal>
          <div className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02] px-8 py-20 sm:py-28 text-center max-w-4xl mx-auto">
            <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.015)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.015)_1px,transparent_1px)] bg-[size:72px_72px]" />

            <h2 className="relative text-[clamp(2rem,4vw,3rem)] font-light tracking-[-0.02em] leading-[1.08] text-white">
              Put your agents{" "}
              <span className="font-serif font-normal italic text-white/70">on rails.</span>
            </h2>

            <p className="relative text-[15px] text-white/50 mt-4 max-w-md mx-auto">
              Connect your first repo in under five minutes.
            </p>

            <div className="relative mt-8 max-w-md mx-auto">
              <WaitlistForm
                source="hero_banner"
                inputClassName="border-white/10 bg-white/5 text-white placeholder:text-white/40"
              />
            </div>

            <div className="relative mt-4">
              <Link
                href={docsUrl}
                className="text-sm text-white/40 hover:text-white/60 transition-colors"
              >
                Read the docs →
              </Link>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
