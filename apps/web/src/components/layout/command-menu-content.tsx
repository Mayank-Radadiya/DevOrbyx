"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Building2,
  GitBranch,
  MessageSquare,
  Settings,
  Users,
  CreditCard,
  ScrollText,
  Shield,
  Sun,
  Moon,
  User,
  X,
} from "lucide-react";
import {
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
  CommandLoading,
} from "@/components/ui/command";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import type { CommandOrg, CommandRepo } from "./command-menu-data";

const settingsCommands = [
  {
    label: "Team Settings",
    value: "team settings members invites roles permissions",
    icon: Users,
    slug: "/team",
    hint: "Team",
    testId: "team-settings",
  },
  {
    label: "Billing & Subscription",
    value: "billing subscription usage stripe plan",
    icon: CreditCard,
    slug: "/billing",
    hint: "Billing",
    testId: "billing-settings",
  },
  {
    label: "Audit Logs",
    value: "audit logs history events activity security",
    icon: ScrollText,
    slug: "/audit-logs",
    hint: "Logs",
    testId: "audit-logs",
  },
  {
    label: "AI Guardrails",
    value: "guardrails custom ai rules compliance standards",
    icon: Shield,
    slug: "/guardrails",
    hint: "Guardrails",
    testId: "guardrails",
  },
  {
    label: "Personal Profile",
    value: "personal profile user account settings",
    icon: User,
    slug: "",
    hint: "Profile",
    testId: "profile",
  },
  {
    label: "Organization Settings",
    value: "organization settings general config",
    icon: Settings,
    slug: "",
    hint: "Settings",
    testId: "org-settings",
  },
];

export interface CommandMenuContentProps {
  orgs: CommandOrg[];
  repos: CommandRepo[];
  isLoading?: boolean;
  error?: string;
  onRetry?: () => void;
  showClose?: boolean;
  showWorkspaceEmpty?: boolean;
  activeOrgSlug?: string;
  onSelect?: () => void;
  purpose?: "navigate" | "ask";
}

// cmdk handles Enter at its root. Keep Enter native on close and retry buttons.
function keepButtonEnter(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key === "Enter") event.stopPropagation();
}

/**
 * Body content of the Command Menu containing the input, search results, and command groups.
 */
export function CommandMenuContent({
  orgs,
  repos,
  isLoading = false,
  error,
  onRetry,
  showClose,
  showWorkspaceEmpty = false,
  activeOrgSlug: explicitActiveOrgSlug,
  onSelect,
  purpose = "navigate",
}: CommandMenuContentProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [search, setSearch] = React.useState("");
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

  const isAsk = purpose === "ask";
  const askRepos = repos.filter((repo) => repo.orgSlug === extractedOrgSlug && repo.isActive);
  const currentThemeLabel = (resolvedTheme || theme || "dark").toLowerCase();

  return (
    <>
      <div className="relative">
        <CommandInput
          ref={inputRef}
          value={search}
          onValueChange={setSearch}
          placeholder={isAsk ? "Search repositories…" : "Type a command or search..."}
          data-testid="command-menu-input"
          className={showClose ? "pe-12" : undefined}
        />
        {showClose && (
          <DialogClose
            aria-label="Close command palette"
            className="absolute end-2 top-2"
            onKeyDown={keepButtonEnter}
            render={<Button size="icon" variant="ghost" />}
          >
            <X aria-hidden="true" />
          </DialogClose>
        )}
      </div>
      {error && (
        <div className="px-3 pt-3">
          <Alert variant="destructive" className="flex items-center justify-between gap-2 p-2">
            <p>{error}</p>
            {onRetry && (
              <Button
                size="sm"
                variant="outline"
                data-testid="command-menu-retry"
                onKeyDown={keepButtonEnter}
                onClick={() => {
                  inputRef.current?.focus();
                  onRetry();
                }}
              >
                Retry
              </Button>
            )}
          </Alert>
        </div>
      )}
      {!isAsk && showWorkspaceEmpty && !isLoading && !error && !search.trim() && (
        <p role="status" className="px-4 pt-3 text-sm text-muted-foreground">
          No workspaces or repositories yet.
        </p>
      )}
      <CommandList
        data-testid="command-menu-list"
        className="min-h-0 flex-1 max-h-none overscroll-contain"
      >
        {!isLoading && (
          <CommandEmpty>{isAsk && !askRepos.length ? "No active repositories in this workspace." : "No results found."}</CommandEmpty>
        )}

        {isLoading && (
          <CommandLoading className="px-2 pb-2 pt-3 text-start">
            <p className="mb-2 px-2">Loading navigation items...</p>
            <div aria-hidden="true" className="space-y-1">
              <div className="h-9 rounded-md bg-surface" />
              <div className="h-9 rounded-md bg-surface" />
            </div>
          </CommandLoading>
        )}

        {isAsk && askRepos.length > 0 && (
          <CommandGroup heading="Repositories">
            {askRepos.map((repo) => (
              <CommandItem
                key={repo.id}
                value={repo.fullName}
                onSelect={() => runCommand(() => router.push(`/dashboard/${extractedOrgSlug}/repos/${repo.id}/ask`))}
              >
                <MessageSquare aria-hidden="true" className="size-4 text-muted-foreground" />
                <span className="truncate">{repo.fullName}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {/* Group 1: Active Repositories */}
        {!isAsk && activeOrgRepos.length > 0 && (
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
                  <GitBranch className="size-4 text-primary" />
                  <div className="flex flex-1 items-center justify-between gap-2 min-w-0">
                    <span className="truncate font-medium">{repo.fullName}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {repo.orgSlug && (
                        <Badge
                          variant="secondary"
                          className="hidden max-w-28 truncate px-2 py-0 text-xs sm:inline-block"
                        >
                          {repo.orgSlug}
                        </Badge>
                      )}
                      {repo.ingestionStatus === "indexing" && (
                        <Badge
                          variant="outline"
                          className="border-warning px-2 py-0 text-xs text-warning"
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

        {!isAsk && activeOrgRepos.length > 0 && <CommandSeparator />}

        {/* Group 2: Organizations */}
        {!isAsk && orgs.length > 0 && (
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
                  <Building2 className="size-4 text-primary" />
                  <div className="flex flex-1 items-center justify-between gap-2 min-w-0">
                    <span className="truncate font-medium">{org.name}</span>
                    <Badge
                      variant="secondary"
                      className="hidden max-w-28 truncate px-2 py-0 text-xs sm:inline-block"
                    >
                      {org.slug}
                    </Badge>
                  </div>
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}

        {!isAsk && orgs.length > 0 && <CommandSeparator />}

        {/* Group 3: Settings Pages */}
        {!isAsk && (
          <CommandGroup heading="Settings" data-testid="command-group-settings">
            {settingsCommands.map(({ label, value, icon: Icon, slug, hint, testId }) => (
              <CommandItem
                key={testId}
                value={value}
                onSelect={() =>
                  runCommand(() =>
                    router.push(
                      extractedOrgSlug
                        ? `/dashboard/${extractedOrgSlug}/settings${slug}`
                        : "/dashboard"
                    )
                  )
                }
                data-testid={`command-item-${testId}`}
              >
                <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
                <span>{label}</span>
                <CommandShortcut className="hidden font-sans tracking-normal sm:inline">
                  {hint}
                </CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {!isAsk && <CommandSeparator />}

        {/* Group 4: Quick Actions */}
        {!isAsk && (
          <CommandGroup heading="Actions" data-testid="command-group-actions">
            <CommandItem
              value="toggle theme switch dark light mode appearance"
              onSelect={() => runCommand(handleToggleTheme)}
              data-testid="command-item-toggle-theme"
            >
              {currentThemeLabel === "dark" ? (
                <Sun className="size-4 text-muted-foreground" />
              ) : (
                <Moon className="size-4 text-muted-foreground" />
              )}
              <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                <span>Toggle Theme</span>
                <span className="text-xs text-muted-foreground capitalize">{currentThemeLabel}</span>
              </div>
              <CommandShortcut className="hidden font-sans tracking-normal sm:inline">
                Theme
              </CommandShortcut>
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>
    </>
  );
}
