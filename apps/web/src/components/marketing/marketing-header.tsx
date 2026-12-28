"use client";

import { useId, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSession } from "@/lib/auth-client";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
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

const focusRing =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const iconControl = cn(
  "flex shrink-0 items-center justify-center rounded-lg border border-input bg-card",
  focusRing
);

/** Renders marketing navigation and account links for the current session. */
export function MarketingHeader({ className }: MarketingHeaderProps) {
  const { data: session, isPending } = useSession();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuId = useId();

  const isAuthenticated = !!session?.user;
  const closeMobileMenu = () => setMobileMenuOpen(false);

  return (
    <header
      data-testid="marketing-header"
      className={cn("sticky top-0 z-50 w-full border-b border-border bg-background", className)}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className={cn("flex items-center gap-2.5 rounded-lg hover:underline", focusRing)}
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-card p-1.5 shadow-xs">
              <Image
                src="/icons/logo.svg"
                alt=""
                width={22}
                height={22}
                priority
                style={{ width: "auto", height: "auto" }}
              />
            </span>
            <span className="font-sans text-base font-bold tracking-tight text-foreground">
              DevOrbyx
            </span>
          </Link>

          <nav
            aria-label="Main navigation"
            className="hidden items-center gap-6 text-sm font-medium whitespace-nowrap text-muted-foreground lg:flex"
          >
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={cn("rounded-sm transition-colors hover:text-foreground", focusRing)}
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="hidden shrink-0 items-center gap-3 lg:flex">
          <ThemeToggle
            className={cn(
              iconControl,
              "size-9 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
            )}
            iconClassName="size-4"
          />

          {isPending ? (
            <div
              aria-hidden="true"
              className="h-9 w-24 animate-pulse rounded-lg bg-muted/60 motion-reduce:animate-none"
            />
          ) : isAuthenticated ? (
            <Link
              href="/dashboard"
              className={cn(buttonVariants({ size: "sm", className: "gap-2 font-medium" }))}
            >
              <LayoutDashboard className="size-4" />
              <span>Dashboard</span>
            </Link>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/sign-in"
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm", className: "text-sm font-medium" })
                )}
              >
                Sign In
              </Link>
              <Link
                href="/sign-in"
                className={cn(
                  buttonVariants({ size: "sm", className: "gap-1.5 font-medium shadow-xs" })
                )}
              >
                <span>Get Started</span>
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <ThemeToggle
            className={cn(iconControl, "size-8 text-muted-foreground")}
            iconClassName="size-3.5"
          />
          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            className={cn(iconControl, "size-9 text-foreground")}
            aria-controls={mobileMenuId}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
          >
            {mobileMenuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>
      </div>

      <div
        id={mobileMenuId}
        hidden={!mobileMenuOpen}
        className="max-h-[calc(100dvh-4rem)] space-y-4 overflow-y-auto px-4 pt-3 pb-6 lg:hidden"
      >
        {mobileMenuOpen && (
          <>
            <nav aria-label="Mobile navigation" className="flex flex-col space-y-2.5">
              {NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={closeMobileMenu}
                  className={cn(
                    "rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground",
                    focusRing
                  )}
                >
                  {link.label}
                </Link>
              ))}
            </nav>

            <div className="flex flex-col gap-2 border-t border-border pt-2">
              {isAuthenticated ? (
                <Link
                  href="/dashboard"
                  onClick={closeMobileMenu}
                  className={cn(buttonVariants({ className: "w-full justify-center gap-2" }))}
                >
                  <LayoutDashboard className="size-4" />
                  <span>Go to Dashboard</span>
                </Link>
              ) : (
                <>
                  <Link
                    href="/sign-in"
                    onClick={closeMobileMenu}
                    className={cn(
                      buttonVariants({ variant: "outline", className: "w-full justify-center" })
                    )}
                  >
                    Sign In
                  </Link>
                  <Link
                    href="/sign-in"
                    onClick={closeMobileMenu}
                    className={cn(buttonVariants({ className: "w-full justify-center gap-1.5" }))}
                  >
                    <span>Get Started for Free</span>
                    <ArrowRight className="size-3.5" />
                  </Link>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </header>
  );
}
