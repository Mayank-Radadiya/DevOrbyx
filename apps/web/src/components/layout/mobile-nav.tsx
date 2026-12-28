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
import { CommandMenuTrigger } from "@/components/layout/command-menu";
import { NavItemLink } from "@/components/layout/sidebar";
import { buildOrgNav, type NavItem } from "@/components/layout/nav-config";
import { signOutAndRedirect } from "@/lib/auth-client";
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

  const handleSignOut = signOutAndRedirect;

  return (
    <header
      data-testid="mobile-nav"
      className={cn(
        "sticky top-0 z-40 flex h-14 min-w-0 items-center justify-between gap-3 border-b border-border bg-background px-4 text-foreground md:hidden",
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
                className="size-10"
                aria-label="Open navigation menu"
                data-testid="mobile-nav-trigger"
              />
            }
          >
            <Menu />
          </SheetTrigger>
          <SheetContent
            data-testid="mobile-nav-sheet"
            aria-label="Workspace navigation"
            className="gap-3 overflow-hidden border-sidebar-border bg-sidebar text-sidebar-foreground motion-reduce:transition-none"
          >
            <SheetHeader>
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-sidebar-border bg-sidebar-accent p-1">
                  <Image
                    src="/icons/logo.svg"
                    alt=""
                    width={20}
                    height={20}
                    style={{ width: "auto", height: "auto" }}
                  />
                </span>
                <SheetTitle className="min-w-0 truncate leading-5">{orgName ?? orgSlug}</SheetTitle>
              </div>
            </SheetHeader>

            <Separator className="bg-sidebar-border" />

            {/* Mirrors the desktop sidebar links; closes on activation */}
            <ScrollArea className="-mx-1 w-auto flex-1" overscrollContain>
              <nav aria-label="Workspace" className="flex flex-col gap-1 p-1">
                {nav.primary.map((item: NavItem) => (
                  <NavItemLink
                    key={item.href}
                    item={item}
                    pathname={pathname}
                    onNavigate={closeSheet}
                  />
                ))}
                <p className="px-3 pb-1 pt-4 text-xs font-medium text-muted-foreground">Manage</p>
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

            <Separator className="bg-sidebar-border" />

            <SheetFooter className="shrink-0">
              <Link
                href="/settings/profile"
                onClick={closeSheet}
                data-testid="mobile-nav-profile-link"
                className="flex min-h-10 w-full items-center gap-3 rounded-md border border-transparent px-3 py-2 text-sm font-medium hover:border-input hover:bg-sidebar-accent focus-visible:outline-hidden focus-visible:inset-ring-2 focus-visible:inset-ring-sidebar-ring"
              >
                <User className="size-4 shrink-0" />
                <span>User Profile</span>
              </Link>
              <Button
                variant="ghost"
                data-testid="mobile-nav-sign-out-button"
                onClick={() => void handleSignOut()}
                className="min-h-10 w-full justify-start gap-3 px-3 text-sm text-danger hover:border-input hover:bg-sidebar-accent hover:text-danger"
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
          className="flex min-w-0 items-center gap-2 rounded-md hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-card p-1 shadow-xs">
            <Image
              src="/icons/logo.svg"
              alt="DevOrbyx Logo"
              width={20}
              height={20}
              priority
              style={{ width: "auto", height: "auto" }}
            />
          </span>
          <span className="truncate text-sm font-semibold">{orgName ?? orgSlug}</span>
        </Link>
      </div>

      {/* Right-side controls */}
      <div className="flex shrink-0 items-center gap-2">
        <CommandMenuTrigger className="size-10 sm:size-10 sm:justify-center sm:px-0 [&>kbd]:hidden [&>span]:hidden" />
        <NotificationBell pollingIntervalMs={30000} className="border-input" />
      </div>
    </header>
  );
}
