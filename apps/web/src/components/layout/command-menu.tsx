"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { CommandDialog } from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CommandMenuContent } from "./command-menu-content";
import { useCommandMenuData, type CommandOrg, type CommandRepo } from "./command-menu-data";

export { CommandMenuContent, useCommandMenuData };
export type { CommandMenuContentProps } from "./command-menu-content";
export type { CommandOrg, CommandRepo };

export interface CommandMenuProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  defaultOpen?: boolean;
  initialOrgs?: CommandOrg[];
  initialRepos?: CommandRepo[];
  activeOrgSlug?: string;
}

/**
 * Event name for opening the command menu from any component without prop drilling.
 */
export const OPEN_COMMAND_MENU_EVENT = "devorbit:open-command-menu";

/**
 * Programmatically triggers the global command palette to open.
 */
export function openCommandMenu(purpose: "navigate" | "ask" = "navigate"): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_COMMAND_MENU_EVENT, { detail: purpose }));
  }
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

  return (
    <Button
      variant="outline"
      data-testid="command-menu-trigger"
      aria-label="Open command palette"
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K"
      onClick={onClick ?? (() => openCommandMenu())}
      className={cn("size-(--target) gap-2 rounded-lg bg-surface px-0 text-text-muted sm:w-36 sm:justify-start sm:px-3 lg:w-52", className)}
    >
      <Search aria-hidden="true" className="size-4" />
      <span className="hidden text-caption sm:inline">Search...</span>
      <kbd
        data-testid="command-menu-shortcut"
        aria-hidden="true"
        className="ms-auto hidden rounded-sm border border-hairline bg-bg px-1.5 text-meta text-text-muted sm:inline"
      >
        {shortcutLabel}
      </kbd>
    </Button>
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
  const [purpose, setPurpose] = React.useState<"navigate" | "ask">("navigate");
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

  const { orgs, repos, isLoading, error, hasFetched, refetch } = useCommandMenuData(
    initialOrgs,
    initialRepos,
    isOpen
  );

  // Global keydown listener for Cmd+K / Ctrl+K
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!e.repeat) {
          if (!isOpen) setPurpose("navigate");
          setOpen(!isOpen);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, setOpen]);

  // Listen for custom event trigger
  React.useEffect(() => {
    const handleOpenEvent = (event: Event) => {
      setPurpose(event instanceof CustomEvent && event.detail === "ask" ? "ask" : "navigate");
      setOpen(true);
    };
    window.addEventListener(OPEN_COMMAND_MENU_EVENT, handleOpenEvent);
    return () => window.removeEventListener(OPEN_COMMAND_MENU_EVENT, handleOpenEvent);
  }, [setOpen]);

  return (
    <CommandDialog
      open={isOpen}
      onOpenChange={setOpen}
      className="h-[min(28rem,calc(100dvh-3rem))] border-border motion-reduce:transition-none"
      title={purpose === "ask" ? "Choose a repository to ask" : "Quick Navigation & Commands"}
      description={purpose === "ask" ? "Search active repositories in this workspace." : "Search organizations, repositories, settings, or trigger actions."}
    >
      <CommandMenuContent
        key={purpose}
        purpose={purpose}
        orgs={orgs}
        repos={repos}
        isLoading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        showClose
        showWorkspaceEmpty={hasFetched && orgs.length === 0 && repos.length === 0}
        activeOrgSlug={activeOrgSlug}
        onSelect={() => setOpen(false)}
      />
    </CommandDialog>
  );
}
