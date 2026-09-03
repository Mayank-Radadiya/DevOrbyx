"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronDown, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const LINKS = [
  { label: "Reviews", href: "/developers" },
  { label: "Guardrails", href: "/developers" },
  { label: "Pricing", href: "/pricing", hasDropdown: true },
];

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-all duration-300",
        scrolled
          ? "border-b border-white/10 bg-[#0d0b0f]/80 backdrop-blur-xl"
          : "border-b border-transparent bg-transparent"
      )}
    >
      <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6 lg:px-12">
        <Link href="/" className="text-lg font-semibold tracking-tight text-white">
          DevOrbyx
        </Link>
        <div className="hidden items-center gap-7 md:flex xl:gap-9">
          {LINKS.map((l) => (
            <Link
              key={l.label}
              href={l.href}
              className="group/nav relative flex items-center gap-1 text-[14px] font-medium text-white/75 transition-colors duration-200 hover:text-white"
            >
              {l.label}
              {l.hasDropdown && (
                <ChevronDown className="size-3.5 text-white/50 transition-colors group-hover/nav:text-white/80" />
              )}
              <span
                aria-hidden
                className="absolute -bottom-1 left-0 h-px w-0 bg-white/60 transition-all duration-300 group-hover/nav:w-full"
              />
            </Link>
          ))}
        </div>
        <div className="hidden items-center gap-5 md:flex">
          <Link
            href="/sign-in"
            className="group flex items-center gap-2.5 text-[14px] font-medium text-white/85 transition-colors hover:text-white"
          >
            <span className="relative flex size-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-orange-400 opacity-60" />
              <span className="relative inline-flex size-2.5 rounded-full bg-orange-500" />
            </span>
            Sign in
          </Link>
          <Button
            size="sm"
            render={<Link href="/sign-in" />}
            className="rounded-full border-white bg-white px-4 text-neutral-900 shadow-none hover:bg-white/90 hover:text-neutral-900"
          >
            Start building
            <ArrowUpRight className="size-4" />
          </Button>
        </div>
        <Sheet>
          <SheetTrigger aria-label="Open menu" className="text-white md:hidden">
            <Menu className="size-5" />
          </SheetTrigger>
          <SheetContent side="right" className="border-white/10 bg-[#0d0b0f] text-white">
            <div className="flex flex-col gap-4 pt-8">
              {LINKS.map((l) => (
                <Link
                  key={l.label}
                  href={l.href}
                  className="text-white/75 transition-colors hover:text-white"
                >
                  {l.label}
                </Link>
              ))}
              <Link href="/sign-in" className="font-medium text-white">
                Start building
              </Link>
            </div>
          </SheetContent>
        </Sheet>
      </nav>
    </header>
  );
}
