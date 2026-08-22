"use client";

import type React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2 } from "lucide-react";
import { buildOrgNav, isNavItemActive, type NavItem } from "@/components/layout/nav-config";
import { cn } from "@/lib/utils";

export interface SidebarProps {
  orgSlug: string;
  /** Display name for the active org; falls back to the slug. */
  orgName?: string;
  className?: string;
}

export interface NavItemLinkProps {
  item: NavItem;
  pathname: string;
  /** Called after activation; used by the mobile sheet to close itself. */
  onNavigate?: () => void;
}

export function NavItemLink({ item, pathname, onNavigate }: NavItemLinkProps): React.ReactElement {
  const isActive = isNavItemActive(pathname, item);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={isActive ? "page" : undefined}
      data-testid={`nav-item-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
      data-active={isActive || undefined}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary",
        isActive
          ? "bg-primary/10 text-primary"
          : "text-muted-foreground hover:bg-accent hover:text-foreground"
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span>{item.label}</span>
    </Link>
  );
}

/**
 * Desktop workspace sidebar.
 *
 * Hidden below the `md` breakpoint (the MobileNav header + Sheet drawer take
 * over on small screens). Sits sticky beneath the top app Header.
 */
export function Sidebar({ orgSlug, orgName, className }: SidebarProps): React.ReactElement {
  const pathname = usePathname();
  const nav = buildOrgNav(orgSlug);

  return (
    <aside
      data-testid="app-sidebar"
      className={cn(
        "sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-64 shrink-0 flex-col border-e border-border/60 bg-card/40 md:flex",
        className
      )}
    >
      {/* Active organization context */}
      <div className="flex items-center gap-2.5 border-b border-border/60 px-4 py-3.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Building2 className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Workspace
          </p>
          <p
            className="truncate text-sm font-semibold text-foreground"
            data-testid="sidebar-org-name"
          >
            {orgName || orgSlug}
          </p>
        </div>
      </div>

      {/* Navigation */}
      <nav aria-label="Workspace" className="flex flex-col gap-1 overflow-y-auto p-3">
        {nav.primary.map((item: NavItem) => (
          <NavItemLink key={item.href} item={item} pathname={pathname} />
        ))}

        <p className="px-3 pb-1 pt-4 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Manage
        </p>
        {nav.settings.map((item: NavItem) => (
          <NavItemLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>
    </aside>
  );
}
