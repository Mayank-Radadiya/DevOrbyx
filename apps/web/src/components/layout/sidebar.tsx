"use client";

import { useEffect, useState, type ReactElement } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, ChevronsUpDown } from "lucide-react";
import { buildWorkspaceNav, isNavItemActive, type NavItem } from "@/components/layout/nav-config";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface SidebarOrg {
  id: string;
  name: string;
  slug: string;
  role?: string;
}

export interface SidebarProps {
  orgSlug: string;
  orgName?: string;
  orgs?: SidebarOrg[];
  role?: string;
  waitingApprovals?: number;
  className?: string;
}

export interface NavItemLinkProps {
  item: NavItem;
  pathname: string;
  onNavigate?: () => void;
}

function isSidebarOrg(candidate: unknown): candidate is SidebarOrg {
  if (typeof candidate !== "object" || !candidate) return false;
  return "id" in candidate && typeof candidate.id === "string"
    && "name" in candidate && typeof candidate.name === "string"
    && "slug" in candidate && typeof candidate.slug === "string"
    && (!("role" in candidate) || typeof candidate.role === "string");
}

/** Reads the viewer's own workspace roles through the existing membership endpoint. */
export function useWorkspaceMemberships(enabled: boolean, desktopOnly = false) {
  const [orgs, setOrgs] = useState<SidebarOrg[]>([]);

  useEffect(() => {
    if (!enabled) return;
    const desktop = desktopOnly ? window.matchMedia("(min-width: 48rem)") : null;
    let request: AbortController | undefined;
    function loadMemberships() {
      request?.abort();
      if (desktop && !desktop.matches) return;
      const controller = new AbortController();
      request = controller;
      void fetch("/api/orgs", { signal: controller.signal, cache: "no-store" })
        .then(async (response) => {
          const rows: unknown = response.ok ? await response.json() : null;
          if (!controller.signal.aborted) setOrgs(Array.isArray(rows) ? rows.filter(isSidebarOrg) : []);
        })
        .catch(() => {
          if (!controller.signal.aborted) setOrgs([]);
        });
    }
    loadMemberships();
    desktop?.addEventListener("change", loadMemberships);
    return () => {
      request?.abort();
      desktop?.removeEventListener("change", loadMemberships);
    };
  }, [enabled, desktopOnly]);

  return orgs;
}

/** Links to a workspace section and exposes its current route and available count. */
export function NavItemLink({ item, pathname, onNavigate }: NavItemLinkProps): ReactElement {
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
        "flex min-h-(--target) w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-caption font-medium outline-hidden focus-visible:inset-ring-2",
        isActive
          ? "bg-sidebar-primary text-sidebar-primary-foreground focus-visible:inset-ring-sidebar-primary-foreground [--sidebar-primary:var(--tint-accent)] [--sidebar-primary-foreground:var(--accent)]"
          : "text-text-muted hover:bg-surface-hover hover:text-text focus-visible:inset-ring-ring"
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{item.label}</span>
      {item.waitingCount !== undefined && (
        <span className="ms-auto rounded-full bg-tint-warning px-1.5 text-meta text-warning tabular-nums">
          {item.waitingCount}<span className="sr-only"> waiting in the workspace overview</span>
        </span>
      )}
    </Link>
  );
}

/** Switches between workspace destinations using a named button and ordinary links. */
export function WorkspaceSwitcher({
  orgSlug, orgName, orgs = [], onNavigate,
}: SidebarProps & { onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);
  const name = orgName || orgSlug;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label="Switch workspace"
        data-testid="org-switcher"
        className="flex min-h-(--target) w-full min-w-0 items-center gap-2 rounded-md px-2 text-start text-ui font-medium hover:bg-surface-hover"
      >
        <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-sm bg-surface-hover text-meta">
          {Array.from(name)[0]?.toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 truncate" data-testid="sidebar-org-name">{name}</span>
        <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52 p-1">
        <ul aria-label="Workspaces" className="grid gap-1">
          {orgs.map((org) => (
            <li key={org.id}>
              <Link
                href={`/dashboard/${org.slug}`}
                aria-current={org.slug === orgSlug ? "true" : undefined}
                onClick={() => { setOpen(false); onNavigate?.(); }}
                className="flex min-h-(--target) min-w-0 items-center justify-between gap-2 rounded-md px-2 text-caption hover:bg-surface-hover"
              >
                <span className="wrap-anywhere">{org.name}</span>
                {org.slug === orgSlug && <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />}
              </Link>
            </li>
          ))}
          <li>
            <Link href="/dashboard" onClick={() => { setOpen(false); onNavigate?.(); }} className="flex min-h-(--target) items-center rounded-md px-2 text-caption hover:bg-surface-hover">
              All workspaces
            </Link>
          </li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** Renders the same purpose groups in the sidebar and mobile drawer. */
export function WorkspaceNavGroups({
  orgSlug, role, waitingApprovals, onNavigate, className,
}: SidebarProps & { onNavigate?: () => void }) {
  const pathname = usePathname() ?? "";
  const groups = buildWorkspaceNav(orgSlug, role, waitingApprovals);
  return (
    <nav aria-label="Workspace" className={cn("flex min-h-0 flex-col gap-4", className)}>
      {groups.map((group) => (
        <div key={group.label}>
          <p className="px-2 pb-1 text-meta font-medium text-text-muted">{group.label}</p>
          <ul className="grid gap-0.5">
            {group.items.map((item) => (
              <li key={item.label}><NavItemLink item={item} pathname={pathname} onNavigate={onNavigate} /></li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Provides a 228px workspace rail above the mobile navigation breakpoint. */
export function Sidebar({ orgSlug, orgName, orgs, role, waitingApprovals, className }: SidebarProps): ReactElement {
  const memberships = useWorkspaceMemberships(!role, true);
  const viewerRole = role ?? memberships.find((org) => org.slug === orgSlug)?.role;
  return (
    <aside
      data-testid="app-sidebar"
      className={cn(
        "sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-[14.25rem] shrink-0 flex-col border-e border-hairline bg-bg text-text md:flex",
        className
      )}
    >
      <div className="p-3">
        <WorkspaceSwitcher orgSlug={orgSlug} orgName={orgName} orgs={orgs ?? memberships} />
      </div>
      <WorkspaceNavGroups
        orgSlug={orgSlug}
        role={viewerRole}
        waitingApprovals={waitingApprovals}
        className="overflow-y-auto overscroll-y-contain px-3 pb-4"
      />
    </aside>
  );
}
