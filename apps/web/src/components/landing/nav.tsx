"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { motion, useReducedMotion, useScroll, useSpring } from "motion/react";
import { ArrowUpRight, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

const LINKS = [
  { label: "Docs", href: docsUrl },
  { label: "Developers", href: "/developers/api" },
  { label: "Pricing", href: "/pricing" },
  { label: "Status", href: "/status" },
];

/** Provides the fixed landing navigation and its compact menu. */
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
      if (y > 480 && y > last + 4) setHidden(true);
      else if (y < last - 4) setHidden(false);
      last = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 focus-within:translate-y-0 motion-safe:transition-transform motion-safe:duration-(--duration-menu)",
        hidden && !reduce && "motion-safe:-translate-y-full",
        scrolled && "px-3 pt-3 sm:px-6"
      )}
    >
      <nav
        aria-label="Main navigation"
        className={cn(
          "relative mx-auto flex h-16 items-center justify-between gap-3 bg-bg text-text",
          scrolled
            ? "max-w-3xl rounded-xl border border-border px-3 sm:px-4"
            : "max-w-7xl border-b border-border px-6 lg:px-12"
        )}
      >
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-md"
          aria-label="DevOrbyx home"
        >
          <span
            aria-hidden
            className="grid size-6 place-items-center rounded-full border border-border-control"
          >
            <span className="size-1.5 rounded-full bg-text" />
          </span>
          <span className="text-base font-semibold tracking-tight">
            Dev<span className="font-serif font-normal text-text-muted italic">Orbyx</span>
          </span>
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          {LINKS.map((link) => (
            <Button
              key={link.label}
              variant="ghost"
              render={<Link href={link.href} />}
              className="min-h-10 px-3 text-ui"
            >
              {link.label}
            </Button>
          ))}
        </div>

        <Button render={<Link href="/sign-in" />} className="hidden min-h-10 md:inline-flex">
          Start building
          <ArrowUpRight aria-hidden className="size-4" />
        </Button>

        <Sheet>
          <SheetTrigger
            aria-label="Open menu"
            render={<Button size="icon-xl" variant="outline" className="md:hidden" />}
          >
            <Menu aria-hidden className="size-5" />
          </SheetTrigger>
          <SheetContent side="right" aria-label="Main navigation">
            <div className="flex flex-col gap-1 pt-8">
              {LINKS.map((link) => (
                <Button
                  key={link.label}
                  variant="ghost"
                  render={<Link href={link.href} />}
                  className="min-h-11 justify-start px-3 text-ui"
                >
                  {link.label}
                </Button>
              ))}
              <div className="mt-4 border-t border-border pt-4">
                <Button render={<Link href="/sign-in" />} className="min-h-11 w-full text-ui">
                  Start building
                  <ArrowUpRight aria-hidden className="size-4" />
                </Button>
              </div>
            </div>
          </SheetContent>
        </Sheet>

        {scrolled && !reduce && (
          <motion.span
            aria-hidden
            style={{ scaleX: progress }}
            className="pointer-events-none absolute inset-x-4 bottom-0 hidden h-px origin-left bg-border-control motion-safe:block"
          />
        )}
      </nav>
    </header>
  );
}
