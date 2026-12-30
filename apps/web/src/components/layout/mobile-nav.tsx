"use client";

import { useState } from "react";
import type React from "react";
import Image from "next/image";
import Link from "next/link";
import { ClipboardCheck, LogOut, Menu, User } from "lucide-react";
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
import { workspaceApprovalsHref } from "@/components/layout/nav-config";
import {
  useWorkspaceMemberships,
  WorkspaceNavGroups,
  WorkspaceSwitcher,
  type SidebarOrg,
} from "@/components/layout/sidebar";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { signOutAndRedirect } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

export interface MobileNavProps {
  orgSlug: string;
  /** Display name for the active org; falls back to the slug. */
  orgName?: string;
  className?: string;
  role?: string;
  orgs?: SidebarOrg[];
  waitingApprovals?: number;
}

/**
 * Mobile-only top navigation bar (below the `md` breakpoint).
 *
 * Replaces the desktop Header on small screens and hosts the workspace
 * navigation inside a left-side Sheet drawer. The desktop Sidebar is hidden
 * here, so the Sheet mirrors its links via the shared nav config.
 */
export function MobileNav({ orgSlug, orgName, className, role, orgs, waitingApprovals }: MobileNavProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const memberships = useWorkspaceMemberships(open && (!role || !orgs));
  const viewerRole = role ?? memberships.find((org) => org.slug === orgSlug)?.role;
  const closeSheet = () => setOpen(false);

  const handleSignOut = signOutAndRedirect;

  return (
    <header
      data-testid="mobile-nav"
      className={cn(
        "sticky top-0 z-40 flex h-14 min-w-0 items-center justify-between gap-2 border-b border-hairline bg-bg px-3 text-text md:hidden",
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
                className="size-(--target)"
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
            className="gap-3 overflow-hidden border-hairline bg-panel text-text motion-reduce:transition-none"
          >
            <SheetHeader>
              <SheetTitle className="sr-only">Workspace navigation</SheetTitle>
              <WorkspaceSwitcher orgSlug={orgSlug} orgName={orgName} orgs={orgs ?? memberships} onNavigate={closeSheet} />
            </SheetHeader>

            <Separator className="bg-sidebar-border" />

            {/* Mirrors the desktop sidebar links; closes on activation */}
            <ScrollArea className="-mx-1 w-auto flex-1" overscrollContain>
              <WorkspaceNavGroups
                orgSlug={orgSlug}
                role={viewerRole}
                waitingApprovals={waitingApprovals}
                onNavigate={closeSheet}
                className="p-1"
              />
            </ScrollArea>

            <Separator className="bg-sidebar-border" />

            <SheetFooter className="shrink-0">
              <Link
                href="/settings/profile"
                onClick={closeSheet}
                data-testid="mobile-nav-profile-link"
                className="flex min-h-10 w-full items-center gap-3 rounded-md border border-transparent px-3 py-2 text-sm font-medium hover:bg-surface-hover focus-visible:outline-hidden focus-visible:inset-ring-2 focus-visible:inset-ring-sidebar-ring"
              >
                <User className="size-4 shrink-0" />
                <span>User Profile</span>
              </Link>
              <Button
                variant="ghost"
                data-testid="mobile-nav-sign-out-button"
                onClick={() => void handleSignOut()}
                className="min-h-10 w-full justify-start gap-3 px-3 text-sm text-danger hover:bg-surface-hover hover:text-danger"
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
          <span className="flex size-6 shrink-0 items-center justify-center">
            <Image
              src="/icons/logo.svg"
              alt="DevOrbyx Logo"
              width={20}
              height={20}
              priority
              style={{ width: "auto", height: "auto" }}
            />
          </span>
          <span className="truncate text-caption font-medium">{orgName ?? orgSlug}</span>
        </Link>
      </div>

      {/* Right-side controls */}
      <div className="flex shrink-0 items-center gap-1">
        <Link
          href={workspaceApprovalsHref(orgSlug)}
          aria-label={waitingApprovals === undefined ? "Approvals" : `Approvals, ${waitingApprovals} waiting`}
          className="relative grid size-(--target) place-items-center rounded-md text-text-muted hover:bg-surface-hover"
        >
          <ClipboardCheck aria-hidden="true" className="size-4" />
          {waitingApprovals !== undefined && (
            <span aria-hidden="true" className="absolute end-0 top-0 rounded-full bg-tint-warning px-1 text-meta text-warning">{waitingApprovals}</span>
          )}
        </Link>
        <CommandMenuTrigger className="size-(--target) sm:size-(--target) sm:justify-center sm:px-0 [&>kbd]:hidden [&>span]:hidden" />
        <NotificationBell pollingIntervalMs={30000} className="border-transparent" />
        <ThemeToggle />
      </div>
    </header>
  );
}
