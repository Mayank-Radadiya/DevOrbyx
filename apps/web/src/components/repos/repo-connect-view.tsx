"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { Building2, GitFork, RefreshCw } from "lucide-react";
import type { OrgRole } from "@/db";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { cn } from "@/lib/utils";
import { getInstallationAction } from "./repo-connect-installation";
import { RepoConnectInstallationPanel } from "./repo-connect-installation-panel";
import { RepoConnectWorkspace } from "./repo-connect-workspace";
import { RepoDeactivateDialog } from "./repo-deactivate-dialog";
import { EASE_OUT_EXPO } from "./repo-connect-motion";
import { useRepoConnect } from "./use-repo-connect";

export { ActiveReposTable, type ActiveReposTableProps } from "./active-repos-table";
export { AvailableReposTable, type AvailableReposTableProps } from "./available-repos-table";

export interface RepoConnectViewProps {
  orgId: string;
  orgSlug: string;
  orgName: string;
  githubInstallationId: string | null | undefined;
  currentUserRole: OrgRole;
  pollingIntervalMs?: number;
  githubAppSlug?: string;
}

/** Connects a GitHub App and manages the organization's repository inventory. */
export function RepoConnectView({
  orgId,
  orgSlug,
  orgName,
  githubInstallationId,
  currentUserRole,
  pollingIntervalMs = 5000,
  githubAppSlug = process.env.NEXT_PUBLIC_GITHUB_APP_SLUG,
}: RepoConnectViewProps) {
  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";
  const reducedMotion = useReducedMotion();
  const data = useRepoConnect({
    orgId,
    canManage,
    githubInstallationId,
    githubAppSlug,
    pollingIntervalMs,
  });
  const {
    activeRepos,
    currentInstallationId,
    isAppNotConnected,
    isConnecting,
    handleConnectClick,
    lastSyncedAt,
    refreshAll,
    isLoadingActive,
    isLoadingAvailable,
    deactivatingRepo,
    setDeactivatingRepo,
    isDeactivating,
    handleDeactivateRepo,
  } = data;
  const installationId = currentInstallationId || githubInstallationId;
  const isConnected = !isAppNotConnected && Boolean(installationId);
  const { canConnectGitHub, connectGitHubUrl } = getInstallationAction({
    orgId,
    orgSlug,
    githubAppSlug,
    installationId,
    isConnected,
    userRole: currentUserRole,
  });
  const activeCount = activeRepos.length;
  const indexingCount = activeRepos.filter((r) => r.ingestionStatus === "indexing").length;
  const readyCount = activeRepos.filter((r) => r.ingestionStatus === "ready").length;

  return (
    <div
      className="relative min-h-screen bg-zinc-50 text-foreground selection:bg-blue-500/20 selection:text-blue-900 transition-colors duration-300 dark:bg-[#050506] dark:selection:text-blue-200"
      data-testid="repo-connect-container"
    >
      {/* Subtle Dynamic Vignette Overlay for Depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,rgba(248,249,250,0.6)_0%,rgba(228,231,236,0.92)_100%)] dark:bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,rgba(14,16,25,0.4)_0%,rgba(5,5,6,0.95)_100%)]"
      />

      {/* Fine Film Grain Noise Layer */}
      <div
        aria-hidden="true"
        className="signin-noise pointer-events-none fixed inset-0 z-0 opacity-20 dark:opacity-40"
      />

      <div className="relative z-10 mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
          className="flex flex-wrap items-center justify-between gap-3"
        >
          {/* Glassmorphic Breadcrumbs */}
          <nav
            aria-label="Breadcrumb"
            className="inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-zinc-600 shadow-xs backdrop-blur-xl transition-all hover:border-zinc-300 dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/15"
          >
            <Link
              href={`/dashboard/${orgSlug}`}
              className="flex items-center gap-1.5 text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white transition-colors"
            >
              <Building2 className="size-3.5 shrink-0 text-blue-500" />
              <span>{orgName}</span>
            </Link>
            <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
              /
            </span>
            <span className="flex items-center gap-1 text-zinc-500 dark:text-zinc-400">
              <GitFork className="size-3.5 shrink-0" />
              <span>Repositories</span>
            </span>
            <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
              /
            </span>
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">Connect</span>
          </nav>

          {/* Right-side Controls */}
          <div className="flex items-center gap-2">
            {/* Live Telemetry Indicator Strip */}
            <div
              className="flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white/80 px-3 py-1.5 text-[11px] font-mono text-zinc-600 shadow-xs backdrop-blur-xl dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400"
              title={`Live telemetry active. Polling every ${Math.round(pollingIntervalMs / 1000)}s.`}
            >
              <span className="relative flex size-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
              </span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-200">Live</span>
              <span className="text-zinc-300 dark:text-zinc-700">·</span>
              <span className="text-zinc-500 dark:text-zinc-400">
                {lastSyncedAt.toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
            </div>

            {/* Refresh Button */}
            <button
              type="button"
              onClick={() => {
                void refreshAll(false);
              }}
              disabled={isLoadingActive || isLoadingAvailable}
              title="Refresh repository telemetry"
              className="flex size-8 items-center justify-center rounded-xl border border-zinc-200/80 bg-white/80 text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-150 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 active:scale-95 disabled:opacity-50 dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
            >
              <RefreshCw
                className={cn(
                  "size-3.5 transition-all",
                  (isLoadingActive || isLoadingAvailable) && "animate-spin text-blue-500"
                )}
              />
              <span className="sr-only">Refresh telemetry</span>
            </button>

            {/* Square Theme Toggle */}
            <ThemeToggle
              className="flex size-8 items-center justify-center rounded-xl border border-zinc-200/80 bg-white/80 text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-150 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
              iconClassName="size-3.5"
              start="top-right"
              variant="circle-blur"
              data-testid="theme-toggle-button"
            />
          </div>
        </motion.div>

        <RepoConnectInstallationPanel
          orgName={orgName}
          githubAppSlug={githubAppSlug}
          installationId={installationId}
          isAppNotConnected={isAppNotConnected}
          isConnected={isConnected}
          isConnecting={isConnecting}
          canManage={canManage}
          canConnectGitHub={canConnectGitHub}
          connectGitHubUrl={connectGitHubUrl}
          handleConnectClick={handleConnectClick}
          reducedMotion={reducedMotion}
          activeCount={activeCount}
          readyCount={readyCount}
          indexingCount={indexingCount}
        />

        <RepoConnectWorkspace
          data={data}
          canManage={canManage}
          connectGitHubUrl={connectGitHubUrl}
          indexingCount={indexingCount}
          isConnected={isConnected}
          orgSlug={orgSlug}
          pollingIntervalMs={pollingIntervalMs}
          readyCount={readyCount}
          reducedMotion={reducedMotion}
        />
      </div>

      {deactivatingRepo && (
        <RepoDeactivateDialog
          deactivatingRepo={deactivatingRepo}
          isDeactivating={isDeactivating}
          onDismiss={() => setDeactivatingRepo(null)}
          handleDeactivateRepo={handleDeactivateRepo}
        />
      )}
    </div>
  );
}
