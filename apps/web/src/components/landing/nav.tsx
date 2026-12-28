"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { motion, useReducedMotion, useScroll, useSpring } from "motion/react";
import { ArrowUpRight, Menu } from "lucide-react";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

const LINKS = [
  { label: "Docs", href: docsUrl },
  { label: "Developers", href: "/developers/api" },
  { label: "Pricing", href: "/pricing" },
  { label: "Status", href: "/status" },
];

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 24, mass: 0.4 });

  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 24);
      // Hide on fast scroll down past hero, reveal on scroll up — skipped if reduced motion
      if (!reduce) {
        if (y > 480 && y > last + 4) setHidden(true);
        else if (y < last - 4) setHidden(false);
      }
      last = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [reduce]);

  return (
    <motion.header
      initial={reduce ? false : { opacity: 0, y: -24 }}
      animate={{ opacity: 1, y: hidden ? "-110%" : "0%" }}
      transition={{ duration: reduce ? 0 : 0.45, delay: 0.15, ease: "easeOut" }}
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-[padding] duration-500 ease-out",
        scrolled ? "px-3 pt-3 sm:px-6" : "px-0 pt-0"
      )}
    >
      <nav
        className={cn(
          "relative mx-auto flex h-16 items-center justify-between overflow-hidden transition-all duration-500 ease-out",
          scrolled
            ? "max-w-3xl rounded-2xl border border-white/10 bg-[#121016]/70 pr-2 pl-5 shadow-[0_16px_48px_-12px_rgba(0,0,0,0.7)] backdrop-blur-xl backdrop-saturate-150 lg:pl-6"
            : "max-w-7xl border-b border-transparent bg-transparent px-6 lg:px-12"
        )}
      >
        <Link href="/" className="group flex items-center gap-2.5" aria-label="DevOrbyx home">
          {/* Orbital mark — differentiation anchor */}
          <span className="relative flex size-6 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-gradient-to-br from-indigo-400 via-white/20 to-amber-400 opacity-80 transition-transform duration-500 group-hover:rotate-90" />
            <span className="absolute inset-[3px] rounded-full bg-ink" />
            <span className="relative size-1.5 rounded-full bg-amber-400 shadow-[0_0_12px_2px_rgba(251,191,36,0.7)]" />
          </span>
          <span className="text-[17px] font-semibold tracking-tight text-white">
            Dev<span className="font-serif font-normal italic text-white/70">Orbyx</span>
          </span>
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          {LINKS.map((l, idx) => (
            <motion.span
              key={l.label}
              initial={reduce ? false : { opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.25 + idx * 0.07 }}
              className="inline-flex"
            >
              <Link
                href={l.href}
                className="rounded-full px-4 py-2 text-[14px] font-medium text-white/65 transition-all duration-200 hover:bg-white/8 hover:text-white focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-ink focus-visible:outline-none"
              >
                {l.label}
              </Link>
            </motion.span>
          ))}
        </div>

        <div className="hidden items-center md:flex">
          {/* Ignition CTA — molten amber, ties to orbital mark + beam cluster */}
          <Link
            href="/sign-in"
            className="group/cta relative inline-flex h-10 items-center gap-2.5 overflow-hidden rounded-full bg-gradient-to-b from-amber-200 via-amber-400 to-amber-500 pr-1.5 pl-5 text-[14px] font-semibold text-[#1a1005] shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_4px_24px_-6px_rgba(245,158,11,0.8)] transition-all duration-300 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_4px_36px_-4px_rgba(245,158,11,1)] focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-ink focus-visible:outline-none"
          >
            <span
              aria-hidden
              className="hero-shimmer pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover/cta:opacity-100"
            />
            <span className="relative">Start building</span>
            <span className="relative flex size-7 items-center justify-center overflow-hidden rounded-full bg-ink text-amber-300">
              <ArrowUpRight className="size-4 transition-transform duration-300 group-hover/cta:translate-x-px group-hover/cta:-translate-y-px group-hover/cta:rotate-45" />
            </span>
          </Link>
        </div>

        <Sheet>
          <SheetTrigger aria-label="Open menu" className="text-white md:hidden">
            <Menu className="size-5" />
          </SheetTrigger>
          <SheetContent
            side="right"
            className="border-white/10 bg-[#121016]/95 text-white backdrop-blur-xl"
          >
            <div className="flex flex-col gap-1 pt-8">
              {LINKS.map((l) => (
                <Link
                  key={l.label}
                  href={l.href}
                  className="rounded-lg px-3 py-2.5 text-white/75 transition-colors hover:bg-white/8 hover:text-white"
                >
                  {l.label}
                </Link>
              ))}
              <div className="mt-4 border-t border-white/10 pt-4">
                <Link
                  href="/sign-in"
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-b from-amber-200 via-amber-400 to-amber-500 text-[15px] font-semibold text-[#1a1005] shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_4px_24px_-6px_rgba(245,158,11,0.8)]"
                >
                  Start building
                  <ArrowUpRight className="size-4" />
                </Link>
              </div>
            </div>
          </SheetContent>
        </Sheet>

        {/* Scroll progress hairline — visible only in glass state */}
        <motion.span
          aria-hidden
          style={reduce ? undefined : { scaleX: progress }}
          className={cn(
            "absolute bottom-0 left-6 right-6 h-px origin-left bg-gradient-to-r from-indigo-400 via-white/60 to-amber-400 transition-opacity duration-500",
            scrolled ? "opacity-100" : "opacity-0"
          )}
        />
      </nav>
    </motion.header>
  );
}
