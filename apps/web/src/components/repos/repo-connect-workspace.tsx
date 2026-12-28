import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { Clock, GitBranch, GitFork, Radio, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { ActiveReposTable } from "./active-repos-table";
import { AvailableReposTable } from "./available-repos-table";
import {
  getUnactivatedRepos,
  searchActiveRepos,
  searchAvailableRepos,
} from "./repo-connect-filters";
import { EASE_OUT_EXPO } from "./repo-connect-motion";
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
  reducedMotion,
}: {
  data: WorkspaceData;
  canManage: boolean;
  connectGitHubUrl: string;
  indexingCount: number;
  isConnected: boolean;
  orgSlug: string;
  pollingIntervalMs: number;
  readyCount: number;
  reducedMotion: boolean | null;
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
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: 0.1, ease: EASE_OUT_EXPO }}
      className="relative overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/90 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.06),0_0_1px_1px_rgba(0,0,0,0.03)] backdrop-blur-2xl transition-[border-color,background-color,box-shadow] duration-300 hover:border-zinc-300 dark:border-white/9 dark:bg-[#0a0b10]/95 dark:shadow-[0_24px_80px_-15px_rgba(0,0,0,0.95),0_0_1px_1px_rgba(255,255,255,0.06)] dark:hover:border-white/15"
    >
      {/* Specular Hairline Top Highlight */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-blue-500/25 to-transparent dark:via-blue-400/30" />

      {/* Panel Header: Tabs & Search Controls */}
      <div className="flex flex-col gap-3 border-b border-zinc-200/70 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-white/8">
        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented Tab Switcher */}
          <div className="flex items-center gap-1 rounded-xl border border-zinc-200/80 bg-zinc-100/80 p-1 dark:border-white/8 dark:bg-white/4">
            <button
              type="button"
              onClick={() => {
                setActiveTab("active");
                setSearchQuery("");
              }}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150",
                activeTab === "active"
                  ? "bg-white text-zinc-900 shadow-xs dark:bg-[#161926] dark:text-zinc-100 border border-zinc-200/60 dark:border-white/10"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
              )}
            >
              <GitBranch className="size-3.5 shrink-0 text-blue-500" />
              <span>Active</span>
              <span
                className={cn(
                  "inline-flex items-center justify-center rounded-full px-1.5 py-0 min-w-4 h-4 font-mono text-[10px] font-bold",
                  activeTab === "active"
                    ? "bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400"
                    : "bg-zinc-200/70 text-zinc-600 dark:bg-white/10 dark:text-zinc-400"
                )}
              >
                {activeRepos.length}
              </span>
            </button>

            {isConnected && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("available");
                  setSearchQuery("");
                }}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150",
                  activeTab === "available"
                    ? "bg-white text-zinc-900 shadow-xs dark:bg-[#161926] dark:text-zinc-100 border border-zinc-200/60 dark:border-white/10"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                )}
              >
                <GitFork className="size-3.5 shrink-0 text-purple-500" />
                <span>Available</span>
                <span
                  className={cn(
                    "inline-flex items-center justify-center rounded-full px-1.5 py-0 min-w-4 h-4 font-mono text-[10px] font-bold",
                    activeTab === "available"
                      ? "bg-purple-500/10 text-purple-600 dark:bg-purple-500/20 dark:text-purple-400"
                      : "bg-zinc-200/70 text-zinc-600 dark:bg-white/10 dark:text-zinc-400"
                  )}
                >
                  {unactivatedAvailableRepos.length}
                </span>
              </button>
            )}
          </div>

          {/* Status Counters Strip */}
          {activeRepos.length > 0 && (
            <div className="hidden sm:flex items-center gap-2.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
              {readyCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/20 bg-emerald-500/5 px-2 py-0.5 text-emerald-600 dark:text-emerald-400">
                  <span className="size-1.5 rounded-full bg-emerald-500 inline-block" />
                  {readyCount} ready
                </span>
              )}
              {indexingCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/20 bg-sky-500/5 px-2 py-0.5 text-sky-600 dark:text-sky-400">
                  <Spinner className="size-2.5 text-sky-500" />
                  {indexingCount} indexing
                </span>
              )}
            </div>
          )}
        </div>

        {/* Filter Search Input */}
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-zinc-400 pointer-events-none" />
          <Input
            ref={searchInputRef}
            placeholder={
              activeTab === "active" ? "Search active repos…" : "Search available repos…"
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 pr-8 text-xs h-9 bg-zinc-50/70 border-zinc-200/80 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500/30 dark:bg-white/3 dark:border-white/10 dark:focus:bg-[#0e1019]"
            data-testid="repo-search-input"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 flex size-4 items-center justify-center rounded-full text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
            >
              <X className="size-3" />
              <span className="sr-only">Clear search</span>
            </button>
          ) : (
            <kbd className="hidden sm:inline-flex absolute right-2.5 top-1/2 -translate-y-1/2 items-center justify-center rounded border border-zinc-200 bg-zinc-100 px-1 py-0.5 font-mono text-[9px] text-zinc-400 dark:border-white/10 dark:bg-white/5 dark:text-zinc-500 pointer-events-none">
              /
            </kbd>
          )}
        </div>
      </div>

      {/* Table Body */}
      <div className="overflow-hidden">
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
      </div>

      {/* Panel Footer: Auto-sync telemetry heartbeat */}
      <div className="flex items-center justify-between border-t border-zinc-200/60 bg-zinc-50/50 px-5 py-3 text-[11px] font-mono text-zinc-500 dark:border-white/6 dark:bg-white/1 dark:text-zinc-400">
        <div className="flex items-center gap-1.5">
          <Clock className="size-3 text-zinc-400" />
          <span>Auto-sync polling active ({Math.round(pollingIntervalMs / 1000)}s interval)</span>
        </div>
        <div className="flex items-center gap-1.5 sm:hidden">
          <Radio className="size-2.5 text-emerald-500 animate-pulse" />
          <span>{lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        </div>
      </div>
    </motion.div>
  );
}
