"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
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
  // ponytail: useMotionValue over setState — the old version re-rendered the whole
  // CTA subtree on every mousemove. Swap for onMouseMove listeners if these move.
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 300, damping: 20 });
  const sy = useSpring(y, { stiffness: 300, damping: 20 });
  if (reduce) return <span className="inline-flex">{children}</span>;
  return (
    <motion.span
      className="inline-flex"
      style={{ x: sx, y: sy }}
      onMouseMove={
        canHover
          ? (e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const dx = e.clientX - (rect.left + rect.width / 2);
              const dy = e.clientY - (rect.top + rect.height / 2);
              x.set(Math.max(-4, Math.min(4, dx * 0.1)));
              y.set(Math.max(-4, Math.min(4, dy * 0.1)));
            }
          : undefined
      }
      onMouseLeave={() => {
        x.set(0);
        y.set(0);
      }}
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
  const spotlight = useMotionTemplate`radial-gradient(640px circle at calc(${sx} * 100%) calc(${sy} * 100%), oklch(1 0 0 / 0.09), transparent 68%)`;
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
      <div className="hero-grid-dark absolute inset-0" />
      <div aria-hidden className="hero-ember absolute inset-0" />
      {/* One overlay does both jobs: seats the beams vertically and darkens the
           left gutter under the headline. Two stacked gradients read as noise. */}
      <div className="absolute inset-0 bg-[linear-gradient(to_top,rgba(13,11,15,0.82),transparent_55%,rgba(13,11,15,0.28)),linear-gradient(to_right,rgba(13,11,15,0.6),transparent_45%)]" />
      {!reduce && (
        <motion.div
          className="absolute inset-0 hidden [@media(pointer:fine)]:block"
          style={{ background: spotlight }}
        />
      )}
      <div className="signin-noise absolute inset-0 mix-blend-overlay" style={{ opacity: 0.025 }} />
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
  { n: "01", label: "Policy Gates", text: "Two hard stops before any code ships." },
  { n: "02", label: "Blast Radius", text: "Max files and lines enforced per run." },
  { n: "03", label: "Cost Control", text: "Hard caps + auto-kill, BYOK from day one." },
  { n: "04", label: "Audit Trail", text: "Every run replays deterministically." },
];

export function Hero() {
  // The backdrop runs three infinite CSS animations (Ken Burns, sheen, shimmer).
  // Pause them once the hero leaves the viewport so they stop compositing a
  // full-viewport layer for every section below.
  const sectionRef = useRef<HTMLElement>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setPaused(!entry.isIntersecting), {
      rootMargin: "80px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section
      ref={sectionRef}
      data-paused={paused}
      className="hero-motion group relative overflow-hidden bg-[#0d0b0f] text-white"
    >
      <HeroBackdrop />
      <div className="relative mx-auto flex min-h-[100svh] w-full max-w-7xl flex-col px-6 pt-32 pb-14 lg:px-12 lg:pt-40">
        <Reveal>
          <span className="relative inline-flex items-center gap-2 overflow-hidden rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-[12px] font-medium text-white/85 backdrop-blur-sm transition-colors duration-300 hover:border-white/30 hover:bg-white/8 md:text-[13px]">
            <span aria-hidden className="hero-shimmer pointer-events-none absolute inset-0" />
            <span aria-hidden className="relative flex size-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400/70" />
              <span className="relative inline-flex size-1.5 rounded-full bg-amber-300" />
            </span>
            <span className="relative">Now in early access</span>
          </span>
        </Reveal>

        {/* -ml optically pulls the cap-height of "AI" to the container edge. */}
        <h1 className="mt-10 -ml-[0.06em] max-w-5xl text-[clamp(2.75rem,7vw,5.5rem)] leading-[1.02] font-light tracking-[-0.04em] text-balance">
          <span className="bg-gradient-to-b from-white to-white/70 bg-clip-text text-transparent">
            <StaggerLine words={["AI", "agents", "write", "code."]} delay={0.15} />
          </span>
          <Reveal delay={0.55} y={16}>
            <span className="mt-3 block font-serif font-normal tracking-normal text-white/70 italic">
              Your team writes the rules<span className="text-amber-300 not-italic">.</span>
            </span>
          </Reveal>
        </h1>

        <Reveal delay={0.65}>
          <div
            aria-hidden
            className="mt-5 h-px max-w-sm bg-gradient-to-r from-white/40 via-white/15 to-transparent"
          />
        </Reveal>

        <Reveal delay={0.72}>
          <p className="mt-7 max-w-md text-sm leading-relaxed text-white/65 md:text-[15px]">
            Define who can dispatch agents, what code they can touch, and what they can spend —
            before a single line is written.
          </p>
        </Reveal>

        <Reveal delay={0.8}>
          <div className="mt-11 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-3">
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
                  <ArrowRight className="size-4 transition-transform duration-300 ease-out group-hover/btn:translate-x-1" />
                </span>
              </Button>
            </MagneticCta>
            <Button
              size="lg"
              variant="outline"
              render={<Link href="/developers/api" />}
              className="group/play rounded-full border-white/10 bg-white/8 px-6 text-[14px] font-medium text-white shadow-none backdrop-blur-sm hover:border-white/20 hover:bg-white/14 hover:text-white focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0b0f] focus-visible:outline-none"
            >
              Watch the governance loop
              <span className="flex size-5 items-center justify-center rounded-full bg-white/15 transition-transform duration-300 ease-out group-hover/play:scale-110">
                <Play className="ml-px size-2.5 fill-white text-white" />
              </span>
            </Button>
          </div>
        </Reveal>

        {/* Tertiary. One hairline, no label — the ledger below carries the detail. */}
        <Reveal delay={0.86}>
          <div className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-white/35">
            <span aria-hidden>Or</span>
            <WaitlistForm
              source="hero_banner"
              compact
              className="w-full max-w-none sm:w-auto"
              inputClassName="rounded-full border-white/10 bg-white/5 text-white placeholder:text-white/35 backdrop-blur-sm"
            />
            <span className="text-white/30">for early access</span>
          </div>
        </Reveal>

        <div className="mt-auto">
          <Reveal delay={0.9}>
            <dl className="mt-24 grid grid-cols-1 gap-px overflow-hidden border-y border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
              {LEDGER.map((item) => (
                <div
                  key={item.n}
                  className="group/cell relative bg-[#0d0b0f] px-6 py-5 transition-colors duration-300 hover:bg-white/[0.02]"
                >
                  <span
                    aria-hidden
                    className="absolute inset-x-0 top-0 h-px origin-left scale-x-0 bg-gradient-to-r from-amber-300/80 via-amber-300/30 to-transparent transition-transform duration-500 ease-out group-hover/cell:scale-x-100"
                  />
                  <dt className="flex items-baseline gap-3 font-mono text-[11px] tracking-[0.2em] text-white/40 uppercase">
                    <span className="text-white transition-colors duration-300 group-hover/cell:text-amber-300">
                      {item.n}
                    </span>
                    {item.label}
                  </dt>
                  <dd className="mt-2 text-sm text-white/65">{item.text}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
