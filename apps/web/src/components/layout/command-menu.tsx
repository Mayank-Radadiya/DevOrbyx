"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Search,
  Building2,
  GitBranch,
  Settings,
  Users,
  CreditCard,
  ScrollText,
  Shield,
  Sun,
  Moon,
  User,
} from "lucide-react";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
  CommandLoading,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/auth-client";

export interface CommandOrg {
  id: string;
  name: string;
  slug: string;
  role?: string;
}

export interface CommandRepo {
  id: string;
  orgId: string;
  orgSlug?: string;
  fullName: string;
  isActive: boolean;
  ingestionStatus?: string;
}

export interface CommandMenuProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  defaultOpen?: boolean;
  initialOrgs?: CommandOrg[];
  initialRepos?: CommandRepo[];
  activeOrgSlug?: string;
}

export interface CommandMenuContentProps {
  orgs: CommandOrg[];
  repos: CommandRepo[];
  isLoading?: boolean;
  activeOrgSlug?: string;
  onSelect?: () => void;
}

/**
 * Event name for opening the command menu from any component without prop drilling.
 */
export const OPEN_COMMAND_MENU_EVENT = "devorbit:open-command-menu";

/**
 * Programmatically triggers the global command palette to open.
 */
export function openCommandMenu(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_COMMAND_MENU_EVENT));
  }
}

/**
 * Background hook for fetching user organizations and repositories gracefully.
 */
export function useCommandMenuData(initialOrgs?: CommandOrg[], initialRepos?: CommandRepo[]) {
  const { data: session, isPending } = useSession();
  const isAuthenticated = Boolean(session?.user);

  const [orgs, setOrgs] = React.useState<CommandOrg[]>(initialOrgs ?? []);
  const [repos, setRepos] = React.useState<CommandRepo[]>(initialRepos ?? []);
  const [isLoading, setIsLoading] = React.useState<boolean>(false);
  const [hasFetched, setHasFetched] = React.useState<boolean>(
    Boolean(initialOrgs?.length || initialRepos?.length)
  );

  const fetchData = React.useCallback(async () => {
    // Only authenticated users have organizations and repositories
    if (!isAuthenticated) {
      setOrgs([]);
      setRepos([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const orgsRes = await fetch("/api/orgs", {
        headers: { "Content-Type": "application/json" },
      });

      // 401 Unauthorized or 403 Forbidden: user has no active session or org permissions.
      // Silently fail closed without interrupting the user with an error toast.
      if (orgsRes.status === 401 || orgsRes.status === 403) {
        setIsLoading(false);
        setOrgs([]);
        setRepos([]);
        setHasFetched(true);
        return;
      }

      if (!orgsRes.ok) {
        setIsLoading(false);
        return;
      }

      const rawOrgs = await orgsRes.json();
      if (!Array.isArray(rawOrgs)) {
        setIsLoading(false);
        return;
      }

      const fetchedOrgs: CommandOrg[] = rawOrgs.map((o: Record<string, unknown>) => ({
        id: String(o.id || ""),
        name: String(o.name || ""),
        slug: String(o.slug || ""),
        role: o.role ? String(o.role) : undefined,
      }));
      setOrgs(fetchedOrgs);

      // Fetch repos for each org in parallel
      const repoPromises = fetchedOrgs.map(async (org) => {
        try {
          const reposRes = await fetch(`/api/orgs/${org.id}/repos`, {
            headers: { "Content-Type": "application/json" },
          });
          if (!reposRes.ok) return [];
          const rawRepos = await reposRes.json();
          if (!Array.isArray(rawRepos)) return [];

          return rawRepos.map((r: Record<string, unknown>) => ({
            id: String(r.id || ""),
            orgId: org.id,
            orgSlug: org.slug,
            fullName: String(r.fullName || r.full_name || ""),
            isActive: r.isActive !== undefined ? Boolean(r.isActive) : Boolean(r.is_active),
            ingestionStatus: r.ingestionStatus ? String(r.ingestionStatus) : undefined,
          })) as CommandRepo[];
        } catch {
          return [];
        }
      });

      const settledResults = await Promise.allSettled(repoPromises);
      const combinedRepos: CommandRepo[] = [];
      for (const result of settledResults) {
        if (result.status === "fulfilled") {
          combinedRepos.push(...result.value);
        }
      }

      setRepos(combinedRepos);
      setHasFetched(true);
    } catch {
      // Gracefully fail closed without breaking the UI or showing intrusive toasts
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated]);

  React.useEffect(() => {
    // Only auto-fetch if authenticated and no initial mock data was provided
    if (isAuthenticated && !isPending && !initialOrgs && !initialRepos) {
      fetchData();
    } else if (!isAuthenticated && !isPending && !initialOrgs && !initialRepos) {
      setOrgs([]);
      setRepos([]);
    }
  }, [fetchData, isAuthenticated, isPending, initialOrgs, initialRepos]);

  return {
    orgs,
    repos,
    isLoading,
    hasFetched,
    refetch: fetchData,
  };
}

/**
 * Helper hook to detect client operating system for shortcut formatting (⌘K vs Ctrl+K).
 * Avoids hydration mismatches by returning a default during SSR and updating on mount.
 */
export function useShortcutKey(): { shortcutSymbol: string; shortcutLabel: string } {
  const [shortcut, setShortcut] = React.useState({
    shortcutSymbol: "⌘",
    shortcutLabel: "⌘K",
  });

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      const isMac =
        navigator.userAgent.toUpperCase().includes("MAC") ||
        (navigator as unknown as { userAgentData?: { platform?: string } }).userAgentData?.platform
          ?.toUpperCase()
          .includes("MAC");
      if (!isMac) {
        setShortcut({
          shortcutSymbol: "Ctrl",
          shortcutLabel: "Ctrl+K",
        });
      }
    }
  }, []);

  return shortcut;
}

/**
 * Visual trigger button formatted like a search bar to display in headers and navigation bars.
 */
export function CommandMenuTrigger({
  className,
  onClick,
}: {
  className?: string;
  onClick?: () => void;
}) {
  const { shortcutLabel } = useShortcutKey();

  const handleClick = (_e: React.MouseEvent<HTMLButtonElement>) => {
    if (onClick) {
      onClick();
    } else {
      openCommandMenu();
    }
  };

  return (
    <button
      type="button"
      data-testid="command-menu-trigger"
      aria-label="Open command palette"
      onClick={handleClick}
      className={cn(
        "group relative flex h-8 w-44 sm:w-56 md:w-64 items-center justify-between rounded-lg border border-border/80 bg-muted/40 px-2.5 text-xs text-muted-foreground transition-all hover:border-border hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shadow-2xs cursor-pointer",
        className
      )}
    >
      <span className="flex items-center gap-2">
        <Search className="size-3.5 opacity-70 group-hover:opacity-100 transition-opacity" />
        <span className="hidden sm:inline">Search...</span>
        <span className="sm:hidden">Search</span>
      </span>
      <kbd
        data-testid="command-menu-shortcut"
        className="pointer-events-none inline-flex h-5 select-none items-center gap-0.5 rounded border border-border/80 bg-background px-1.5 font-mono text-[10px] font-medium text-muted-foreground shadow-2xs"
      >
        {shortcutLabel}
      </kbd>
    </button>
  );
}

/**
 * Body content of the Command Menu containing the input, search results, and command groups.
 */
export function CommandMenuContent({
  orgs,
  repos,
  isLoading = false,
  activeOrgSlug: explicitActiveOrgSlug,
  onSelect,
}: CommandMenuContentProps) {
  const router = useRouter();
  const pathname = usePathname() || "";
  const { theme, resolvedTheme, setTheme } = useTheme();

  // Extract active org slug from pathname (/dashboard/[slug]/...) if present
  const extractedOrgSlug = React.useMemo(() => {
    if (explicitActiveOrgSlug) return explicitActiveOrgSlug;
    const match = pathname.match(/^\/dashboard\/([^/]+)/);
    if (match && match[1] && match[1] !== "new") {
      return match[1];
    }
    return orgs[0]?.slug || "";
  }, [explicitActiveOrgSlug, pathname, orgs]);

  // Action runner: executes route change or function and runs onSelect
  const runCommand = React.useCallback(
    (commandFn: () => void) => {
      onSelect?.();
      commandFn();
    },
    [onSelect]
  );

  // Toggle Theme Action
  const handleToggleTheme = React.useCallback(() => {
    const current = resolvedTheme || theme;
    const nextTheme = current === "dark" ? "light" : "dark";
    setTheme(nextTheme);
  }, [resolvedTheme, theme, setTheme]);

  // Active org repositories or all repositories
  const activeOrgRepos = React.useMemo(() => {
    if (!extractedOrgSlug) return repos;
    const matching = repos.filter((r) => r.orgSlug === extractedOrgSlug);
    // If user is inside an org with repos, show those; otherwise show all repos with org tags
    return matching.length > 0 ? matching : repos;
  }, [repos, extractedOrgSlug]);

  const currentThemeLabel = (resolvedTheme || theme || "dark").toLowerCase();

  return (
    <>
      <CommandInput placeholder="Type a command or search..." data-testid="command-menu-input" />
      <CommandList data-testid="command-menu-list">
        <CommandEmpty>No results found.</CommandEmpty>

        {isLoading && repos.length === 0 && orgs.length === 0 && (
          <CommandLoading>
            <div className="flex items-center justify-center gap-2 py-3">
              <span className="size-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              <span>Loading navigation items...</span>
            </div>
          </CommandLoading>
        )}

        {/* Group 1: Active Repositories */}
        {activeOrgRepos.length > 0 && (
          <CommandGroup heading="Repositories" data-testid="command-group-repos">
            {activeOrgRepos.map((repo) => {
              const targetOrgSlug = repo.orgSlug || extractedOrgSlug || "default";
              const chatUrl = `/dashboard/${targetOrgSlug}/repos/${repo.id}/chat`;

              return (
                <CommandItem
                  key={`repo-${repo.id}`}
                  value={`repo ${repo.fullName} ${repo.orgSlug || ""}`}
                  onSelect={() => runCommand(() => router.push(chatUrl))}
                  data-testid={`command-item-repo-${repo.id}`}
                >
                  <GitBranch className="mr-2 size-4 text-primary shrink-0" />
                  <div className="flex flex-1 items-center justify-between gap-2 min-w-0">
                    <span className="truncate font-medium">{repo.fullName}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {repo.orgSlug && (
                        <Badge variant="secondary" className="font-mono text-[10px] py-0 px-1.5">
                          {repo.orgSlug}
                        </Badge>
                      )}
                      {repo.ingestionStatus === "indexing" && (
                        <Badge
                          variant="outline"
                          className="text-[10px] text-amber-500 border-amber-500/40 py-0 px-1"
                        >
                          Indexing
                        </Badge>
                      )}
                    </div>
                  </div>
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}

        {activeOrgRepos.length > 0 && <CommandSeparator />}

        {/* Group 2: Organizations */}
        {orgs.length > 0 && (
          <CommandGroup heading="Organizations" data-testid="command-group-orgs">
            {orgs.map((org) => {
              const orgUrl = `/dashboard/${org.slug}`;

              return (
                <CommandItem
                  key={`org-${org.id}`}
                  value={`organization org ${org.name} ${org.slug}`}
                  onSelect={() => runCommand(() => router.push(orgUrl))}
                  data-testid={`command-item-org-${org.slug}`}
                >
                  <Building2 className="mr-2 size-4 text-primary shrink-0" />
                  <div className="flex flex-1 items-center justify-between gap-2 min-w-0">
                    <span className="truncate font-medium">{org.name}</span>
                    <Badge variant="secondary" className="font-mono text-[10px] py-0 px-1.5">
                      {org.slug}
                    </Badge>
                  </div>
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}

        {orgs.length > 0 && <CommandSeparator />}

        {/* Group 3: Settings Pages */}
        <CommandGroup heading="Settings" data-testid="command-group-settings">
          <CommandItem
            value="team settings members invites roles permissions"
            onSelect={() =>
              runCommand(() =>
                router.push(
                  extractedOrgSlug ? `/dashboard/${extractedOrgSlug}/settings/team` : "/dashboard"
                )
              )
            }
            data-testid="command-item-team-settings"
          >
            <Users className="mr-2 size-4 text-muted-foreground shrink-0" />
            <span>Team Settings</span>
            <CommandShortcut>Team</CommandShortcut>
          </CommandItem>

          <CommandItem
            value="billing subscription usage stripe plan"
            onSelect={() =>
              runCommand(() =>
                router.push(
                  extractedOrgSlug
                    ? `/dashboard/${extractedOrgSlug}/settings/billing`
                    : "/dashboard"
                )
              )
            }
            data-testid="command-item-billing-settings"
          >
            <CreditCard className="mr-2 size-4 text-muted-foreground shrink-0" />
            <span>Billing &amp; Subscription</span>
            <CommandShortcut>Billing</CommandShortcut>
          </CommandItem>

          <CommandItem
            value="audit logs history events activity security"
            onSelect={() =>
              runCommand(() =>
                router.push(
                  extractedOrgSlug
                    ? `/dashboard/${extractedOrgSlug}/settings/audit-logs`
                    : "/dashboard"
                )
              )
            }
            data-testid="command-item-audit-logs"
          >
            <ScrollText className="mr-2 size-4 text-muted-foreground shrink-0" />
            <span>Audit Logs</span>
            <CommandShortcut>Logs</CommandShortcut>
          </CommandItem>

          <CommandItem
            value="guardrails custom ai rules compliance standards"
            onSelect={() =>
              runCommand(() =>
                router.push(
                  extractedOrgSlug
                    ? `/dashboard/${extractedOrgSlug}/settings/guardrails`
                    : "/dashboard"
                )
              )
            }
            data-testid="command-item-guardrails"
          >
            <Shield className="mr-2 size-4 text-muted-foreground shrink-0" />
            <span>AI Guardrails</span>
          </CommandItem>

          <CommandItem
            value="personal profile user account settings"
            onSelect={() =>
              runCommand(() =>
                router.push(
                  extractedOrgSlug ? `/dashboard/${extractedOrgSlug}/settings` : "/dashboard"
                )
              )
            }
            data-testid="command-item-profile"
          >
            <User className="mr-2 size-4 text-muted-foreground shrink-0" />
            <span>Personal Profile</span>
          </CommandItem>

          <CommandItem
            value="organization settings general config"
            onSelect={() =>
              runCommand(() =>
                router.push(
                  extractedOrgSlug ? `/dashboard/${extractedOrgSlug}/settings` : "/dashboard"
                )
              )
            }
            data-testid="command-item-org-settings"
          >
            <Settings className="mr-2 size-4 text-muted-foreground shrink-0" />
            <span>Organization Settings</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        {/* Group 4: Quick Actions */}
        <CommandGroup heading="Actions" data-testid="command-group-actions">
          <CommandItem
            value="toggle theme switch dark light mode appearance"
            onSelect={() => runCommand(handleToggleTheme)}
            data-testid="command-item-toggle-theme"
          >
            {currentThemeLabel === "dark" ? (
              <Sun className="mr-2 size-4 text-amber-400 shrink-0" />
            ) : (
              <Moon className="mr-2 size-4 text-indigo-400 shrink-0" />
            )}
            <div className="flex flex-1 items-center justify-between">
              <span>Toggle Theme</span>
              <span className="text-xs text-muted-foreground capitalize">{currentThemeLabel}</span>
            </div>
            <CommandShortcut>Theme</CommandShortcut>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </>
  );
}

/**
 * Global Command Palette (Cmd+K / Ctrl+K) Navigation component.
 */
export function CommandMenu({
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  defaultOpen = false,
  initialOrgs,
  initialRepos,
  activeOrgSlug,
}: CommandMenuProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState<boolean>(defaultOpen);

  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  const setOpen = React.useCallback(
    (nextOpen: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(nextOpen);
      }
      controlledOnOpenChange?.(nextOpen);
    },
    [isControlled, controlledOnOpenChange]
  );

  // Background fetch data
  const { orgs, repos, isLoading } = useCommandMenuData(initialOrgs, initialRepos);

  // Global keydown listener for Cmd+K / Ctrl+K
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!isOpen);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, setOpen]);

  // Listen for custom event trigger
  React.useEffect(() => {
    const handleOpenEvent = () => setOpen(true);
    window.addEventListener(OPEN_COMMAND_MENU_EVENT, handleOpenEvent);
    return () => window.removeEventListener(OPEN_COMMAND_MENU_EVENT, handleOpenEvent);
  }, [setOpen]);

  return (
    <CommandDialog
      open={isOpen}
      onOpenChange={setOpen}
      title="Quick Navigation & Commands"
      description="Search organizations, repositories, settings, or trigger actions."
    >
      <CommandMenuContent
        orgs={orgs}
        repos={repos}
        isLoading={isLoading}
        activeOrgSlug={activeOrgSlug}
        onSelect={() => setOpen(false)}
      />
    </CommandDialog>
  );
}
