"use client";
import Link from "next/link";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeroBackground } from "@/components/landing/hero-background";
import { HeroLine } from "@/components/landing/hero-copy";
import { PolicyTerminal } from "@/components/landing/policy-terminal";
import { HeroTicker } from "@/components/landing/hero-ticker";
import { useHoverCapable } from "@/lib/hooks/use-hover-capable";

function MagneticCta({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const canHover = useHoverCapable();
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  if (reduce) return <span className="inline-flex">{children}</span>;
  return (
    <motion.span
      className="inline-flex"
      animate={{ x: offset.x, y: offset.y }}
      transition={{ type: "spring", stiffness: 300, damping: 20 }}
      onMouseMove={
        canHover
          ? (e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const dx = e.clientX - (rect.left + rect.width / 2);
              const dy = e.clientY - (rect.top + rect.height / 2);
              setOffset({
                x: Math.max(-4, Math.min(4, dx * 0.1)),
                y: Math.max(-4, Math.min(4, dy * 0.1)),
              });
            }
          : undefined
      }
      onMouseLeave={() => setOffset({ x: 0, y: 0 })}
    >
      {children}
    </motion.span>
  );
}

export function Hero() {
  return (
    <section id="top" className="relative min-h-screen overflow-hidden">
      <HeroBackground />

      {/* === Main grid: left copy + right terminal === */}
      <div className="relative mx-auto max-w-7xl px-6 pt-28 pb-20 lg:px-12 lg:pt-36 lg:pb-32">
        <div className="grid grid-cols-1 items-center gap-16 lg:grid-cols-2 lg:gap-12">
          {/* ─── Left column: Copy ─── */}
          <div className="flex flex-col">
            {/* Status badge */}
            <HeroLine>
              <p className="mb-8 inline-flex items-center gap-2 self-start rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 font-mono text-[11px] text-white/50 backdrop-blur-sm">
                <span aria-hidden className="relative flex size-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
                </span>
                governance plane for ai coding agents
              </p>
            </HeroLine>

            {/* Hero headline */}
            <h1 className="text-[clamp(3rem,6vw,5.5rem)] font-semibold leading-[1.0] tracking-tight">
              <HeroLine delay={0.06}>
                <span className="block text-white">Give agents</span>
              </HeroLine>
              <HeroLine delay={0.12}>
                <span className="block text-white">a role.</span>
              </HeroLine>
              <HeroLine delay={0.18}>
                <span className="hero-italic-line mt-1 block font-serif font-normal italic text-white/35">
                  Not the keys.
                </span>
              </HeroLine>
            </h1>

            {/* Subheading */}
            <HeroLine delay={0.26}>
              <p className="mt-7 max-w-md text-base leading-relaxed text-white/40 sm:text-[17px]">
                Spend caps, No-Go Zones, and blast-radius limits — enforced before a single line of
                AI code touches your repo.
              </p>
            </HeroLine>

            {/* CTA row */}
            <HeroLine delay={0.34}>
              <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
                <MagneticCta>
                  <Button
                    size="lg"
                    render={<Link href="/sign-in" />}
                    className="hero-cta-primary group relative overflow-hidden"
                  >
                    <span className="relative z-10 flex items-center gap-2">
                      Start governed
                      <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </span>
                  </Button>
                </MagneticCta>

                <Button
                  size="lg"
                  variant="outline"
                  render={<Link href="/developers" />}
                  className="hero-cta-secondary group"
                >
                  <Terminal className="size-4 opacity-60 group-hover:opacity-100 transition-opacity" />
                  See guardrails
                </Button>
              </div>
            </HeroLine>

            {/* Social proof / trust strip */}
            <HeroLine delay={0.42}>
              <div className="mt-10 flex items-center gap-4">
                <div className="h-px flex-1 max-w-[64px] bg-white/10" />
                <p className="font-mono text-[10px] tracking-widest text-white/20 uppercase">
                  trusted by engineering leads
                </p>
                <div className="h-px flex-1 max-w-[64px] bg-white/10" />
              </div>
            </HeroLine>
          </div>

          {/* ─── Right column: Policy Terminal ─── */}
          <HeroLine delay={0.2}>
            <div className="relative lg:pl-4">
              {/* Glow halo behind the card */}
              <div
                aria-hidden
                className="pointer-events-none absolute -inset-10 rounded-[30px]"
                style={{
                  background:
                    "radial-gradient(ellipse 60% 60% at 50% 50%, oklch(0.6315 0.1974 263.2789 / 0.12), transparent 70%)",
                }}
              />

              <PolicyTerminal />

              {/* Stat pills below the terminal */}
              <div className="mt-4 grid grid-cols-3 gap-2">
                {[
                  { label: "Requests intercepted", value: "2.4M+" },
                  { label: "Zones enforced", value: "18k" },
                  { label: "Blast radius avg.", value: "−91%" },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-center"
                  >
                    <p className="font-mono text-sm font-semibold text-white/80">{stat.value}</p>
                    <p className="mt-0.5 font-mono text-[9px] text-white/25 uppercase tracking-wider">
                      {stat.label}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </HeroLine>
        </div>
      </div>

      {/* Scrolling ticker at the bottom */}
      <HeroTicker />
      <a href="#trusted" className="hero-scroll-cue">
        scroll
      </a>
    </section>
  );
}
