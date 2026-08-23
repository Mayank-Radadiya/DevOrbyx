"use client";

import { useState } from "react";
import type React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, User } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { NavItemLink } from "@/components/layout/sidebar";
import { buildOrgNav, type NavItem } from "@/components/layout/nav-config";
import { signOut } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

export interface MobileNavProps {
  orgSlug: string;
  /** Display name for the active org; falls back to the slug. */
  orgName?: string;
  className?: string;
}

/**
 * Mobile-only top navigation bar (below the `md` breakpoint).
 *
 * Replaces the desktop Header on small screens and hosts the workspace
 * navigation inside a left-side Sheet drawer. The desktop Sidebar is hidden
 * here, so the Sheet mirrors its links via the shared nav config.
 */
export function MobileNav({ orgSlug, orgName, className }: MobileNavProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const nav = buildOrgNav(orgSlug);
  const closeSheet = () => setOpen(false);

  const handleSignOut = async () => {
    try {
      await signOut({
        fetchOptions: {
          onSuccess: () => {
            window.location.href = "/sign-in";
          },
        },
      });
    } catch {
      window.location.href = "/sign-in";
    }
  };

  return (
    <header
      data-testid="mobile-nav"
      className={cn(
        "sticky top-0 z-40 flex h-14 w-full items-center justify-between border-b border-border/60 bg-background/95 px-4 backdrop-blur-sm supports-backdrop-filter:bg-background/80 md:hidden",
        className
      )}
    >
      {/* Hamburger + Brand */}
      <div className="flex min-w-0 items-center gap-2">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                aria-label="Open navigation menu"
                data-testid="mobile-nav-trigger"
              />
            }
          >
            <Menu />
          </SheetTrigger>
          <SheetContent data-testid="mobile-nav-sheet" aria-label="Workspace navigation">
            <SheetHeader>
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-lg border border-border/80 bg-card p-1 shadow-xs">
                  <Image
                    src="/icons/logo.svg"
                    alt="DevOrbit Logo"
                    width={20}
                    height={20}
                    className="drop-shadow-[0_1px_4px_rgba(77,133,255,0.35)]"
                    style={{ width: "auto", height: "auto" }}
                  />
                </span>
                <SheetTitle className="truncate">{orgName ?? orgSlug}</SheetTitle>
              </div>
            </SheetHeader>

            <Separator />

            {/* Mirrors the desktop sidebar links; closes on activation */}
            <ScrollArea className="-mx-1 flex-1">
              <nav aria-label="Workspace" className="flex flex-col gap-1 p-1">
                {nav.primary.map((item: NavItem) => (
                  <NavItemLink
                    key={item.href}
                    item={item}
                    pathname={pathname}
                    onNavigate={closeSheet}
                  />
                ))}
                <p className="px-3 pb-1 pt-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Manage
                </p>
                {nav.settings.map((item: NavItem) => (
                  <NavItemLink
                    key={item.href}
                    item={item}
                    pathname={pathname}
                    onNavigate={closeSheet}
                  />
                ))}
              </nav>
            </ScrollArea>

            <Separator />

            <SheetFooter>
              <Link
                href="/settings/profile"
                onClick={closeSheet}
                data-testid="mobile-nav-profile-link"
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary"
              >
                <User className="size-4 shrink-0" />
                <span>User Profile</span>
              </Link>
              <Button
                variant="ghost"
                data-testid="mobile-nav-sign-out-button"
                onClick={() => void handleSignOut()}
                className="w-full justify-start px-3 text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <LogOut />
                <span>Sign Out</span>
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>

        <Link
          href={`/dashboard/${orgSlug}`}
          data-testid="mobile-nav-brand-link"
          className="flex min-w-0 items-center gap-2 rounded-lg transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-card p-1 shadow-xs">
            <Image
              src="/icons/logo.svg"
              alt="DevOrbit Logo"
              width={20}
              height={20}
              priority
              className="drop-shadow-[0_1px_4px_rgba(77,133,255,0.35)]"
              style={{ width: "auto", height: "auto" }}
            />
          </span>
          <span className="truncate text-sm font-semibold tracking-tight text-foreground">
            {orgName ?? orgSlug}
          </span>
        </Link>
      </div>

      {/* Right-side controls */}
      <div className="flex shrink-0 items-center gap-2">
        <NotificationBell pollingIntervalMs={30000} />
      </div>
    </header>
  );
}
