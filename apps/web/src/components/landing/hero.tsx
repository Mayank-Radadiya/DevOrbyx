"use client";
import Link from "next/link";
import { useState } from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from "motion/react";
import { ArrowRight, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/landing/reveal";
import { WaitlistForm } from "@/components/landing/waitlist-form";
import { useHoverCapable } from "@/lib/hooks/use-hover-capable";
import { EASE_OUT } from "@/lib/ease";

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

function HeroBackdrop() {
  const reduce = useReducedMotion();
  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.3);
  const sx = useSpring(mx, { stiffness: 80, damping: 22, mass: 0.8 });
  const sy = useSpring(my, { stiffness: 80, damping: 22, mass: 0.8 });
  const spotlight = useMotionTemplate`radial-gradient(520px circle at calc(${sx} * 100%) calc(${sy} * 100%), oklch(1 0 0 / 0.07), transparent 65%)`;
  return (
    <div
      aria-hidden
      onMouseMove={(e) => {
        if (reduce) return;
        const r = e.currentTarget.getBoundingClientRect();
        mx.set((e.clientX - r.left) / r.width);
        my.set((e.clientY - r.top) / r.height);
      }}
      className="absolute inset-0 overflow-hidden bg-[#0d0b0f]"
    >
      {/* Beam artwork — self-hosted, exact registry look. Slow Ken Burns drift. */}
      <div className="hero-photo absolute inset-0">
        <picture>
          <source srcSet="/images/hero-beams.avif" type="image/avif" />
          <img
            src="/images/hero-beams.jpg"
            alt=""
            fetchPriority="high"
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
        </picture>
      </div>
      {/* Light sheen sweep across beams */}
      <div aria-hidden className="hero-sheen absolute inset-0" />
      <div className="hero-scanlines absolute inset-0" />
      <div className="hero-grid-dark absolute inset-0" />
      {/* Overlays: keep beams vibrant, text readable */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#0d0b0f]/80 via-transparent to-[#0d0b0f]/25" />
      <div className="absolute inset-0 bg-gradient-to-r from-[#0d0b0f]/60 via-transparent to-transparent" />
      {!reduce && (
        <motion.div
          className="absolute inset-0 hidden [@media(pointer:fine)]:block"
          style={{ background: spotlight }}
        />
      )}
      <div className="signin-noise absolute inset-0 mix-blend-overlay" style={{ opacity: 0.035 }} />
      <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0d0b0f]/60 to-transparent" />
    </div>
  );
}

function StaggerLine({ words, delay }: { words: string[]; delay: number }) {
  const reduce = useReducedMotion();
  if (reduce) return <span className="block">{words.join(" ")}</span>;
  return (
    <span className="block overflow-hidden pb-[0.08em] -mb-[0.08em]">
      {words.map((word, i) => (
        <motion.span
          key={`${word}-${i}`}
          className="mr-[0.28em] inline-block will-change-transform last:mr-0"
          initial={{ y: "115%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.85, delay: delay + i * 0.09, ease: EASE_OUT }}
        >
          {word}
        </motion.span>
      ))}
    </span>
  );
}

const LEDGER = [
  { n: "01", label: "Reviews", text: "Every AI diff read before it merges." },
  { n: "02", label: "Guardrails", text: "Spend caps and No-Go Zones, enforced." },
  { n: "03", label: "Analytics", text: "Velocity and quality, measured." },
];

export function Hero() {
  return (
    <section className="group relative overflow-hidden bg-[#0d0b0f] text-white">
      <HeroBackdrop />
      <div className="relative mx-auto flex min-h-[100svh] w-full max-w-7xl flex-col px-6 pt-32 pb-14 lg:px-12 lg:pt-40">
        <Reveal>
          <span className="relative inline-flex items-center gap-2 overflow-hidden rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-[12px] font-medium text-white/85 backdrop-blur-sm md:text-[13px]">
            <span aria-hidden className="hero-shimmer pointer-events-none absolute inset-0" />
            <span aria-hidden className="text-white/60">
              ✦
            </span>
            <span className="relative">Trusted by industry leaders</span>
          </span>
        </Reveal>

        <h1 className="mt-8 max-w-5xl text-[clamp(2.75rem,7vw,5.5rem)] leading-[1.02] font-light tracking-[-0.02em] text-balance">
          <StaggerLine words={["Ship", "software"]} delay={0.15} />
          <StaggerLine words={["with", "agents"]} delay={0.35} />
          <Reveal delay={0.55} y={16}>
            <span className="mt-1 block font-serif font-normal italic tracking-normal text-white/60">
              kept on rails.
            </span>
          </Reveal>
        </h1>

        <Reveal delay={0.65}>
          <div
            aria-hidden
            className="mt-8 h-px max-w-sm bg-gradient-to-r from-white/40 via-white/15 to-transparent"
          />
        </Reveal>

        <Reveal delay={0.72}>
          <p className="mt-6 max-w-md text-sm leading-relaxed text-white/55 md:text-[15px]">
            PR reviews, guardrails, and analytics — one platform for AI coding agents to do real
            engineering work.
          </p>
        </Reveal>

        <Reveal delay={0.8}>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
            <MagneticCta>
              <Button
                size="lg"
                render={<Link href="/sign-in" />}
                className="group/btn rounded-full border-white bg-white px-7 text-[14px] font-semibold text-[#0d0b0f] shadow-none hover:bg-white"
              >
                <span
                  aria-hidden
                  className="absolute inset-0 translate-y-full rounded-full bg-[#0d0b0f] transition-transform duration-300 ease-out group-hover/btn:translate-y-0"
                />
                <span className="relative z-10 flex items-center gap-2 transition-colors duration-300 group-hover/btn:text-white">
                  Start building
                  <ArrowRight className="size-4" />
                </span>
              </Button>
            </MagneticCta>
            <Button
              size="lg"
              variant="outline"
              render={<Link href="/developers" />}
              className="rounded-full border-white/10 bg-white/8 px-6 text-[14px] font-medium text-white shadow-none backdrop-blur-sm hover:border-white/20 hover:bg-white/14 hover:text-white"
            >
              See how it works
              <span className="flex size-5 items-center justify-center rounded-full bg-white/15">
                <Play className="ml-px size-2.5 fill-white text-white" />
              </span>
            </Button>
          </div>
        </Reveal>

        <Reveal delay={0.86}>
          <div className="mt-6">
            <WaitlistForm
              source="hero_banner"
              inputClassName="border-white/15 bg-white/8 text-white placeholder:text-white/40 backdrop-blur-sm"
            />
          </div>
        </Reveal>

        <div className="mt-auto">
          <Reveal delay={0.9}>
            <dl className="mt-20 grid grid-cols-1 gap-px overflow-hidden border-y border-white/10 bg-white/10 sm:grid-cols-3">
              {LEDGER.map((item) => (
                <div key={item.n} className="bg-[#0d0b0f] px-6 py-6">
                  <dt className="flex items-baseline gap-3 font-mono text-[11px] tracking-[0.2em] text-white/40 uppercase">
                    <span className="text-white">{item.n}</span>
                    {item.label}
                  </dt>
                  <dd className="mt-2 text-sm text-white/55">{item.text}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </div>
      </div>

      {/* Decorative corner frames */}
      <div
        aria-hidden
        className="pointer-events-none absolute top-24 right-6 hidden h-12 w-12 md:block lg:right-12"
      >
        <span className="absolute top-0 right-0 h-px w-full bg-gradient-to-l from-white/20 to-transparent" />
        <span className="absolute top-0 right-0 h-full w-px bg-gradient-to-b from-white/20 to-transparent" />
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute bottom-6 left-6 hidden h-12 w-12 md:block lg:left-12"
      >
        <span className="absolute bottom-0 left-0 h-px w-full bg-gradient-to-r from-white/20 to-transparent" />
        <span className="absolute bottom-0 left-0 h-full w-px bg-gradient-to-t from-white/20 to-transparent" />
      </div>
    </section>
  );
}
