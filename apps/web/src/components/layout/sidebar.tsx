"use client";

import type React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Building2 } from "lucide-react";
import { buildOrgNav, isNavItemActive, type NavItem } from "@/components/layout/nav-config";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface SidebarOrg {
  id: string;
  name: string;
  slug: string;
}

export interface SidebarProps {
  orgSlug: string;
  /** Display name for the active org; falls back to the slug. */
  orgName?: string;
  /** Orgs the user belongs to; renders a switcher when more than one. */
  orgs?: SidebarOrg[];
  className?: string;
}

export interface NavItemLinkProps {
  item: NavItem;
  pathname: string;
  /** Called after activation; used by the mobile sheet to close itself. */
  onNavigate?: () => void;
}

/** Links to a workspace section and exposes its current route to assistive technology. */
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
        "flex min-h-9 w-full min-w-0 items-center gap-3 rounded-md border border-transparent px-3 py-2 text-sm font-medium outline-hidden focus-visible:inset-ring-2",
        isActive
          ? "bg-sidebar-primary text-sidebar-primary-foreground hover:underline focus-visible:inset-ring-sidebar-primary-foreground"
          : "text-sidebar-foreground hover:border-input hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:inset-ring-sidebar-ring"
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 wrap-break-word">{item.label}</span>
    </Link>
  );
}

/**
 * Desktop workspace sidebar.
 *
 * Hidden below the `md` breakpoint (the MobileNav header + Sheet drawer take
 * over on small screens). Sits sticky beneath the top app Header.
 */
export function Sidebar({ orgSlug, orgName, orgs, className }: SidebarProps): React.ReactElement {
  const pathname = usePathname();
  const router = useRouter();
  const nav = buildOrgNav(orgSlug);
  const switcherOrgs = (orgs ?? []).filter((o) => o.slug !== orgSlug);

  return (
    <aside
      data-testid="app-sidebar"
      className={cn(
        "sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-52 shrink-0 flex-col border-e border-sidebar-border bg-sidebar text-sidebar-foreground md:flex lg:w-60",
        className
      )}
    >
      {/* Active organization context */}
      <div className="flex items-center gap-2.5 border-b border-sidebar-border px-4 py-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-sidebar-border bg-sidebar-accent text-sidebar-primary">
          <Building2 aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-muted-foreground">Workspace</p>
          <p
            className="truncate text-sm font-semibold text-foreground"
            data-testid="sidebar-org-name"
          >
            {orgName || orgSlug}
          </p>
        </div>
      </div>

      {switcherOrgs.length > 0 ? (
        <div className="border-b border-sidebar-border px-3 py-2">
          <Select
            value={orgSlug}
            onValueChange={(next) => {
              if (next && next !== orgSlug) router.push(`/dashboard/${next}`);
            }}
          >
            <SelectTrigger
              aria-label="Switch workspace"
              data-testid="org-switcher"
              className="w-full border-input"
            >
              <SelectValue placeholder="Switch workspace" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={orgSlug}>{orgName || orgSlug} (current)</SelectItem>
              {switcherOrgs.map((o) => (
                <SelectItem key={o.id} value={o.slug}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {/* Navigation */}
      <nav
        aria-label="Workspace"
        className="flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-y-contain p-3"
      >
        {nav.primary.map((item: NavItem) => (
          <NavItemLink key={item.href} item={item} pathname={pathname} />
        ))}

        <p className="px-3 pb-1 pt-4 text-xs font-medium text-muted-foreground">Manage</p>
        {nav.settings.map((item: NavItem) => (
          <NavItemLink key={item.href} item={item} pathname={pathname} />
        ))}
      </nav>
    </aside>
  );
}
