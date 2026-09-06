"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSession } from "@/lib/auth-client";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { Button } from "@/components/ui/button";
import { ArrowRight, LayoutDashboard, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface MarketingHeaderProps {
  className?: string;
}

const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "https://docs.devorbit.com";

const NAV_LINKS = [
  { href: "/#features", label: "Features" },
  { href: "/#how-it-works", label: "How It Works" },
  { href: "/pricing", label: "Pricing" },
  { href: docsUrl, label: "Docs" },
  { href: "/developers/api", label: "Developers" },
  { href: "/status", label: "Status" },
];

export function MarketingHeader({ className }: MarketingHeaderProps) {
  const { data: session, isPending } = useSession();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAuthenticated = !!session?.user;

  return (
    <header
      data-testid="marketing-header"
      className={cn(
        "sticky top-0 z-50 w-full border-b border-border/50 bg-background/80 backdrop-blur-md supports-backdrop-filter:bg-background/60",
        className
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand / Logo */}
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
          >
            <span className="flex size-9 items-center justify-center rounded-xl border border-border/80 bg-card p-1.5 shadow-xs">
              <Image
                src="/icons/logo.svg"
                alt="DevOrbit Logo"
                width={22}
                height={22}
                priority
                className="drop-shadow-[0_1px_6px_rgba(77,133,255,0.4)]"
                style={{ width: "auto", height: "auto" }}
              />
            </span>
            <span className="text-base font-bold tracking-tight text-foreground font-sans">
              DevOrbit
            </span>
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-muted-foreground">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="transition-colors hover:text-foreground"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Right-side CTAs & Controls */}
        <div className="hidden md:flex items-center gap-3">
          <ThemeToggle
            className="flex size-9 items-center justify-center rounded-lg border border-border/70 bg-card text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
            iconClassName="size-4"
          />

          {isPending ? (
            <div className="h-9 w-24 animate-pulse rounded-lg bg-muted/60" />
          ) : isAuthenticated ? (
            <Link href="/dashboard">
              <Button size="sm" className="gap-2 font-medium">
                <LayoutDashboard className="size-4" />
                <span>Dashboard</span>
              </Button>
            </Link>
          ) : (
            <div className="flex items-center gap-2">
              <Link href="/sign-in">
                <Button variant="ghost" size="sm" className="text-sm font-medium">
                  Sign In
                </Button>
              </Link>
              <Link href="/sign-in">
                <Button size="sm" className="gap-1.5 font-medium shadow-xs">
                  <span>Get Started</span>
                  <ArrowRight className="size-3.5" />
                </Button>
              </Link>
            </div>
          )}
        </div>

        {/* Mobile Menu Trigger */}
        <div className="flex md:hidden items-center gap-2">
          <ThemeToggle
            className="flex size-8 items-center justify-center rounded-lg border border-border/70 bg-card text-muted-foreground"
            iconClassName="size-3.5"
          />
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="inline-flex size-9 items-center justify-center rounded-lg border border-border/80 bg-card text-foreground"
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
          >
            {mobileMenuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-b border-border/60 bg-background/95 backdrop-blur-lg px-4 pt-3 pb-6 space-y-4">
          <nav className="flex flex-col space-y-2.5">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="pt-2 border-t border-border/50 flex flex-col gap-2">
            {isAuthenticated ? (
              <Link href="/dashboard" onClick={() => setMobileMenuOpen(false)}>
                <Button className="w-full justify-center gap-2">
                  <LayoutDashboard className="size-4" />
                  <span>Go to Dashboard</span>
                </Button>
              </Link>
            ) : (
              <>
                <Link href="/sign-in" onClick={() => setMobileMenuOpen(false)}>
                  <Button variant="outline" className="w-full justify-center">
                    Sign In
                  </Button>
                </Link>
                <Link href="/sign-in" onClick={() => setMobileMenuOpen(false)}>
                  <Button className="w-full justify-center gap-1.5">
                    <span>Get Started for Free</span>
                    <ArrowRight className="size-3.5" />
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
