import { useEffect, useMemo, useRef, useState } from "react";
import { Clock, GitBranch, GitFork, Radio, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ActiveReposTable } from "./active-repos-table";
import { AvailableReposTable } from "./available-repos-table";
import {
  getUnactivatedRepos,
  searchActiveRepos,
  searchAvailableRepos,
} from "./repo-connect-filters";
import type { useRepoConnect } from "./use-repo-connect";

type WorkspaceData = Pick<
  ReturnType<typeof useRepoConnect>,
  | "activeRepos"
  | "availableRepos"
  | "activeTab"
  | "setActiveTab"
  | "isLoadingActive"
  | "isLoadingAvailable"
  | "availableError"
  | "activatingRepoId"
  | "handleActivateRepo"
  | "setDeactivatingRepo"
  | "fetchAvailableRepos"
  | "lastSyncedAt"
>;

/** Renders the repository tabs, search controls and activation tables. */
export function RepoConnectWorkspace({
  data,
  canManage,
  connectGitHubUrl,
  indexingCount,
  isConnected,
  orgSlug,
  pollingIntervalMs,
  readyCount,
}: {
  data: WorkspaceData;
  canManage: boolean;
  connectGitHubUrl: string;
  indexingCount: number;
  isConnected: boolean;
  orgSlug: string;
  pollingIntervalMs: number;
  readyCount: number;
}) {
  const {
    activeRepos,
    availableRepos,
    activeTab,
    setActiveTab,
    isLoadingActive,
    isLoadingAvailable,
    availableError,
    activatingRepoId,
    handleActivateRepo,
    setDeactivatingRepo,
    fetchAvailableRepos,
    lastSyncedAt,
  } = data;
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  // ── Keyboard shortcut: "/" or "Cmd+K" to focus search ─────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "/" || ((e.metaKey || e.ctrlKey) && e.key === "k")) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const unactivatedAvailableRepos = useMemo(
    () => getUnactivatedRepos(availableRepos, activeRepos),
    [availableRepos, activeRepos]
  );
  const filteredActiveRepos = useMemo(
    () => searchActiveRepos(activeRepos, searchQuery),
    [activeRepos, searchQuery]
  );
  const filteredAvailableRepos = useMemo(
    () => searchAvailableRepos(unactivatedAvailableRepos, searchQuery),
    [unactivatedAvailableRepos, searchQuery]
  );

  return (
    <Card className="@container bg-background">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Filter repositories by availability"
            className="flex flex-wrap gap-2"
          >
            <Button
              variant={activeTab === "active" ? "default" : "outline"}
              aria-pressed={activeTab === "active"}
              onClick={() => {
                setActiveTab("active");
                setSearchQuery("");
              }}
              className="tabular-nums"
            >
              <GitBranch aria-hidden="true" />
              <span>Active</span>
              <span>{activeRepos.length}</span>
            </Button>
            {isConnected && (
              <Button
                variant={activeTab === "available" ? "default" : "outline"}
                aria-pressed={activeTab === "available"}
                onClick={() => {
                  setActiveTab("available");
                  setSearchQuery("");
                }}
                className="tabular-nums"
              >
                <GitFork aria-hidden="true" />
                <span>Available</span>
                <span>{unactivatedAvailableRepos.length}</span>
              </Button>
            )}
          </div>

          {activeRepos.length > 0 && (
            <div className="hidden flex-wrap items-center gap-2 tabular-nums sm:flex">
              {readyCount > 0 && <Badge variant="success">{readyCount} ready</Badge>}
              {indexingCount > 0 && <Badge variant="secondary">{indexingCount} indexing</Badge>}
            </div>
          )}
        </div>

        <div className="relative w-full @xl:w-64">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={searchInputRef}
            aria-label={activeTab === "active" ? "Search active repos" : "Search available repos"}
            aria-keyshortcuts="/ Control+k Meta+k"
            placeholder={
              activeTab === "active" ? "Search active repos…" : "Search available repos…"
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="ps-6 pe-8"
            data-testid="repo-search-input"
          />
          {searchQuery ? (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute end-1 top-1/2 -translate-y-1/2"
            >
              <X aria-hidden="true" />
            </Button>
          ) : (
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute end-3 top-1/2 hidden -translate-y-1/2 rounded-sm border border-border bg-surface px-1 font-mono text-xs text-muted-foreground sm:block"
            >
              /
            </kbd>
          )}
        </div>
      </div>

      {activeTab === "active" ? (
        <ActiveReposTable
          repos={filteredActiveRepos}
          isLoading={isLoadingActive && activeRepos.length === 0}
          isConnected={isConnected}
          canManage={canManage}
          orgSlug={orgSlug}
          onDisconnect={setDeactivatingRepo}
          searchQuery={searchQuery}
          availableCount={unactivatedAvailableRepos.length}
          onSwitchToAvailable={() => setActiveTab("available")}
        />
      ) : (
        <AvailableReposTable
          repos={filteredAvailableRepos}
          isLoading={isLoadingAvailable}
          canManage={canManage}
          availableError={availableError}
          unactivatedCount={unactivatedAvailableRepos.length}
          activatingRepoId={activatingRepoId}
          searchQuery={searchQuery}
          onActivate={handleActivateRepo}
          onRetry={() => fetchAvailableRepos(false)}
          activeCount={activeRepos.length}
          connectGitHubUrl={connectGitHubUrl}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-border bg-surface px-4 py-3 text-caption text-muted-foreground tabular-nums sm:px-6">
        <div className="flex items-center gap-2">
          <Clock aria-hidden="true" className="size-4 shrink-0" />
          <span>Auto-sync polling active ({Math.round(pollingIntervalMs / 1000)}s interval)</span>
        </div>
        <div className="flex items-center gap-2 sm:hidden">
          <Radio aria-hidden="true" className="size-4 text-success" />
          <time dateTime={lastSyncedAt.toISOString()} suppressHydrationWarning>
            {lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </time>
        </div>
      </div>
    </Card>
  );
}
