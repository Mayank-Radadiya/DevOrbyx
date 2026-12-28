"use client";

import { useState, useEffect, useCallback, useId, useMemo, useRef } from "react";
import Link from "next/link";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  Building2,
  GitBranch,
  GitFork,
  Search,
  ArrowRight,
  ArrowUpRight,
  Trash2,
  Radio,
  Plus,
  RefreshCw,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  Zap,
  FolderGit2,
  Info,
  Check,
  FileCode2,
  GitPullRequest,
  AlertCircle,
  Clock,
  Loader2,
  Copy,
  ChevronDown,
  X,
} from "lucide-react";
import type { OrgRole, Repo } from "@/db";
import type { AvailableRepo } from "@/lib/validations/repo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogPortal,
  AlertDialogBackdrop,
  AlertDialogViewport,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogClose,
} from "@/components/ui/alert-dialog";
import { toastManager } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import { RepoStatusBadge } from "./repo-status-badge";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { cn } from "@/lib/utils";
import { githubInstallStartPath } from "@/lib/github/install-url";

/** Standard high-craft cubic-bezier ease curve from sign-in page */
const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

// ─── Icons ───────────────────────────────────────────────────────────────────

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className || "size-4"}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

// ─── Constants ───────────────────────────────────────────────────────────────

const REQUIRED_PERMISSIONS = [
  {
    name: "Repository Contents",
    level: "Read & Write",
    purpose:
      "Reads code for analysis and pushes branches/commits for automated AI fixes (matches the GitHub App's registered Contents scope).",
    icon: FileCode2,
  },
  {
    name: "Pull Requests",
    level: "Read & Write",
    purpose:
      "Publishes automated architecture reviews, diff summaries, and targeted fix proposals.",
    icon: GitPullRequest,
  },
  {
    name: "Issues & Discussions",
    level: "Read & Write",
    purpose:
      "Triages bugs, links error traces to files, and coordinates autonomous workflow agents.",
    icon: Sparkles,
  },
  {
    name: "Webhooks",
    level: "Read-only",
    purpose: "Listens for push and PR lifecycle events for zero-delay ingestion triggers.",
    icon: Zap,
  },
];

type RepositoryTab = "active" | "available";

// ─── Props ────────────────────────────────────────────────────────────────────

export interface RepoConnectViewProps {
  orgId: string;
  orgSlug: string;
  orgName: string;
  githubInstallationId: string | null | undefined;
  currentUserRole: OrgRole;
  pollingIntervalMs?: number;
  githubAppSlug?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pipeline Step — the 3-step onboarding spine
// ─────────────────────────────────────────────────────────────────────────────

interface PipelineStepProps {
  number: number;
  label: string;
  sublabel?: string;
  state: "done" | "active" | "pending";
  isLast?: boolean;
}

function PipelineStep({ number, label, sublabel, state, isLast }: PipelineStepProps) {
  return (
    <div className="flex items-center gap-0 flex-1 sm:flex-none">
      {/* Node */}
      <div className="flex items-center shrink-0">
        <div
          className={cn(
            "flex size-7 items-center justify-center rounded-full border text-xs font-semibold font-mono transition-all duration-300 shrink-0",
            state === "done" &&
              "border-emerald-500/80 bg-emerald-500 text-white shadow-[0_0_12px_rgba(16,185,129,0.35)]",
            state === "active" &&
              "border-blue-500 bg-blue-500 text-white shadow-[0_0_12px_rgba(59,130,246,0.35)] ring-2 ring-blue-500/20",
            state === "pending" &&
              "border-zinc-200 bg-zinc-100/80 text-zinc-400 dark:border-white/10 dark:bg-white/4 dark:text-zinc-500"
          )}
        >
          {state === "done" ? <Check className="size-3.5 stroke-[2.5]" /> : number}
        </div>

        {/* Label */}
        <div className="ml-2.5 flex flex-col min-w-0">
          <span
            className={cn(
              "text-xs font-medium leading-none whitespace-nowrap",
              state === "done" && "text-zinc-900 dark:text-zinc-100",
              state === "active" && "text-zinc-900 font-semibold dark:text-zinc-100",
              state === "pending" && "text-zinc-500 dark:text-zinc-400"
            )}
          >
            {label}
          </span>
          {sublabel && (
            <span
              className={cn(
                "mt-0.5 text-[10px] font-mono whitespace-nowrap",
                state === "done" && "text-emerald-600 dark:text-emerald-400",
                state === "active" && "text-blue-600 dark:text-blue-400 font-medium",
                state === "pending" && "text-zinc-400 dark:text-zinc-500"
              )}
            >
              {sublabel}
            </span>
          )}
        </div>
      </div>

      {/* Connector line */}
      {!isLast && (
        <div
          className={cn(
            "mx-3 h-px flex-1 min-w-4 sm:min-w-8 transition-colors duration-300",
            state === "done"
              ? "bg-linear-to-r from-emerald-500/50 to-emerald-500/20"
              : "bg-zinc-200 dark:bg-white/8"
          )}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────────────────────────────────────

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
  const permissionsDisclosureId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const reducedMotion = useReducedMotion();

  const [currentInstallationId, setCurrentInstallationId] = useState<string | null>(
    githubInstallationId && githubInstallationId.trim().length > 0
      ? githubInstallationId.trim()
      : null
  );
  const [availableRepos, setAvailableRepos] = useState<AvailableRepo[]>([]);
  const [activeRepos, setActiveRepos] = useState<Repo[]>([]);
  const [isLoadingAvailable, setIsLoadingAvailable] = useState<boolean>(
    Boolean(currentInstallationId && canManage)
  );
  const [isLoadingActive, setIsLoadingActive] = useState<boolean>(Boolean(currentInstallationId));
  const [availableError, setAvailableError] = useState<string | null>(null);
  const [isAppNotConnected, setIsAppNotConnected] = useState<boolean>(!currentInstallationId);

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeTab, setActiveTab] = useState<RepositoryTab>("active");
  const [hasAutoSwitchedTab, setHasAutoSwitchedTab] = useState<boolean>(false);
  const [activatingRepoId, setActivatingRepoId] = useState<number | string | null>(null);
  const [deactivatingRepo, setDeactivatingRepo] = useState<Repo | null>(null);
  const [isDeactivating, setIsDeactivating] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date>(new Date());
  const [showPermissions, setShowPermissions] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<boolean>(false);

  // Sync prop changes into currentInstallationId
  useEffect(() => {
    if (githubInstallationId && githubInstallationId.trim().length > 0) {
      setCurrentInstallationId(githubInstallationId.trim());
      setIsAppNotConnected(false);
    } else if (githubInstallationId === null) {
      setCurrentInstallationId(null);
      setIsAppNotConnected(true);
    }
  }, [githubInstallationId]);

  // Support ?tab=available in URL search params (e.g. after OAuth / installation callback redirect)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("tab") === "available") {
        setActiveTab("available");
        setHasAutoSwitchedTab(true);
      }
    }
  }, []);

  // When available repos load, if active repos count is 0 and available repos exist, switch to available tab once
  useEffect(() => {
    if (!hasAutoSwitchedTab && activeRepos.length === 0 && availableRepos.length > 0) {
      setActiveTab("available");
      setHasAutoSwitchedTab(true);
    }
  }, [hasAutoSwitchedTab, activeRepos.length, availableRepos.length]);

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

  // ── Data Fetching ──────────────────────────────────────────────────────────

  const refreshOrgStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/orgs/${orgId}`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });
      if (res.ok) {
        const orgData = await res.json();
        const instId = orgData.githubInstallationId?.trim() || null;
        setCurrentInstallationId(instId);
        setIsAppNotConnected(!instId);
        if (instId) {
          setIsConnecting(false);
        }
        return instId;
      }
    } catch (err) {
      console.error("Failed to check organization status:", err);
    }
    return currentInstallationId;
  }, [orgId, currentInstallationId]);

  const fetchActiveRepos = useCallback(
    async (isSilent = false) => {
      if (!isSilent) setIsLoadingActive(true);
      try {
        const res = await fetch(`/api/orgs/${orgId}/repos`, {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });
        if (res.ok) {
          const data: Repo[] = await res.json();
          setActiveRepos(data);
          setLastSyncedAt(new Date());
          if (data.length > 0) {
            setIsAppNotConnected(false);
            setIsConnecting(false);
          }
        }
      } catch (err) {
        console.error("Failed to fetch active repositories:", err);
      } finally {
        if (!isSilent) setIsLoadingActive(false);
      }
    },
    [orgId]
  );

  const fetchAvailableRepos = useCallback(
    async (isSilent = false, _overrideInstallationId?: string | null) => {
      if (!isSilent) setIsLoadingAvailable(true);
      setAvailableError(null);

      if (!canManage) {
        setIsLoadingAvailable(false);
        return;
      }

      try {
        const res = await fetch(`/api/orgs/${orgId}/repos/available`, {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });

        if (res.status === 400 || res.status === 404) {
          const body = await res.json().catch(() => ({}));
          const errText = String(body.error || body.details || "").toLowerCase();
          if (
            errText.includes("github app not connected") ||
            errText.includes("not found") ||
            errText.includes("revoked")
          ) {
            setIsAppNotConnected(true);
            setCurrentInstallationId(null);
            setAvailableRepos([]);
            setIsConnecting(false);
            return;
          }
        }

        if (res.ok) {
          const data: AvailableRepo[] = await res.json();
          setAvailableRepos(data);
          setIsAppNotConnected(false);
          setAvailableError(null);
          setIsConnecting(false);
          // Sync org status to pick up any reconciled installation ID
          void refreshOrgStatus();
        } else {
          const errorData = await res.json().catch(() => ({}));
          setAvailableError(
            errorData.error || "Failed to load available repositories from GitHub."
          );
          setIsConnecting(false);
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Network error fetching repositories";
        setAvailableError(message);
        setIsConnecting(false);
      } finally {
        if (!isSilent) setIsLoadingAvailable(false);
      }
    },
    [orgId, canManage, refreshOrgStatus]
  );

  const refreshAll = useCallback(
    async (isSilent = false) => {
      const freshInstId = await refreshOrgStatus();
      await Promise.all([fetchActiveRepos(isSilent), fetchAvailableRepos(isSilent, freshInstId)]);
    },
    [refreshOrgStatus, fetchActiveRepos, fetchAvailableRepos]
  );

  useEffect(() => {
    fetchActiveRepos(false);
    fetchAvailableRepos(false);
  }, [fetchActiveRepos, fetchAvailableRepos]);

  // Telemetry heartbeat and auto-polling
  useEffect(() => {
    const interval = setInterval(() => {
      fetchActiveRepos(true);
      if (
        activeTab === "available" ||
        activeRepos.length === 0 ||
        isConnecting ||
        isAppNotConnected
      ) {
        fetchAvailableRepos(true);
        if (isConnecting || isAppNotConnected) {
          void refreshOrgStatus();
        }
      }
    }, pollingIntervalMs);
    return () => clearInterval(interval);
  }, [
    fetchActiveRepos,
    fetchAvailableRepos,
    refreshOrgStatus,
    activeTab,
    activeRepos.length,
    isConnecting,
    isAppNotConnected,
    pollingIntervalMs,
  ]);

  // Window focus and visibility change auto-refresh (e.g. returning from GitHub App install tab)
  useEffect(() => {
    const handleFocusOrVisibility = () => {
      if (document.visibilityState === "visible") {
        setIsConnecting(false);
        void refreshAll(true);
      }
    };

    window.addEventListener("focus", handleFocusOrVisibility);
    document.addEventListener("visibilitychange", handleFocusOrVisibility);
    return () => {
      window.removeEventListener("focus", handleFocusOrVisibility);
      document.removeEventListener("visibilitychange", handleFocusOrVisibility);
    };
  }, [refreshAll]);

  // ── Actions ────────────────────────────────────────────────────────────────

  const handleActivateRepo = async (repo: AvailableRepo) => {
    if (!canManage) return;
    try {
      setActivatingRepoId(repo.github_repo_id);
      const res = await fetch(`/api/orgs/${orgId}/repos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          github_repo_id: repo.github_repo_id,
          full_name: repo.full_name,
          default_branch: repo.default_branch,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toastManager.add({
          title: "Activation Failed",
          description: data.error || "Could not activate repository.",
          type: "error",
        });
        return;
      }

      const activatedRecord: Repo = data;
      setActiveRepos((prev) => {
        const withoutCurrent = prev.filter(
          (r) => String(r.githubRepoId) !== String(repo.github_repo_id)
        );
        return [activatedRecord, ...withoutCurrent];
      });

      toastManager.add({
        title: "Repository Activated",
        description: `${repo.full_name} is now queued for indexing.`,
        type: "success",
      });

      fetchActiveRepos(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "An unexpected error occurred.";
      toastManager.add({ title: "Activation Failed", description: message, type: "error" });
    } finally {
      setActivatingRepoId(null);
    }
  };

  const handleDeactivateRepo = async () => {
    if (!deactivatingRepo || !canManage) return;
    try {
      setIsDeactivating(true);
      const res = await fetch(`/api/orgs/${orgId}/repos/${deactivatingRepo.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });

      const data = await res.json();
      if (!res.ok) {
        toastManager.add({
          title: "Disconnection Failed",
          description: data.error || "Could not disconnect repository.",
          type: "error",
        });
        return;
      }

      setActiveRepos((prev) => prev.filter((r) => r.id !== deactivatingRepo.id));
      toastManager.add({
        title: "Repository Disconnected",
        description: `${deactivatingRepo.fullName} was deactivated successfully.`,
        type: "success",
      });
      setDeactivatingRepo(null);
      fetchActiveRepos(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "An unexpected error occurred.";
      toastManager.add({ title: "Disconnection Failed", description: message, type: "error" });
    } finally {
      setIsDeactivating(false);
    }
  };

  const handleCopyInstallationId = () => {
    const instId = currentInstallationId || githubInstallationId;
    if (!instId) return;
    navigator.clipboard.writeText(instId);
    setCopiedId(true);
    toastManager.add({
      title: "Copied to clipboard",
      description: `Installation ID ${instId} copied.`,
      type: "success",
    });
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleConnectClick = () => {
    if (githubAppSlug) {
      setIsConnecting(true);
      setTimeout(() => {
        setIsConnecting(false);
      }, 30000);
    }
  };

  // ── Computed Values ────────────────────────────────────────────────────────

  const activeRepoIdSet = useMemo(
    () => new Set(activeRepos.map((r) => String(r.githubRepoId))),
    [activeRepos]
  );
  const activeFullNameSet = useMemo(
    () => new Set(activeRepos.map((r) => r.fullName.toLowerCase())),
    [activeRepos]
  );

  const unactivatedAvailableRepos = useMemo(
    () =>
      availableRepos.filter(
        (repo) =>
          !activeRepoIdSet.has(String(repo.github_repo_id)) &&
          !activeFullNameSet.has(repo.full_name.toLowerCase())
      ),
    [availableRepos, activeRepoIdSet, activeFullNameSet]
  );

  const filteredActiveRepos = useMemo(() => {
    if (!searchQuery.trim()) return activeRepos;
    const q = searchQuery.toLowerCase().trim();
    return activeRepos.filter(
      (r) => r.fullName.toLowerCase().includes(q) || r.defaultBranch.toLowerCase().includes(q)
    );
  }, [activeRepos, searchQuery]);

  const filteredAvailableRepos = useMemo(() => {
    if (!searchQuery.trim()) return unactivatedAvailableRepos;
    const q = searchQuery.toLowerCase().trim();
    return unactivatedAvailableRepos.filter(
      (r) =>
        r.full_name.toLowerCase().includes(q) || (r.default_branch || "").toLowerCase().includes(q)
    );
  }, [unactivatedAvailableRepos, searchQuery]);

  const isConnected = !isAppNotConnected && Boolean(currentInstallationId || githubInstallationId);

  const canConnectGitHub = isConnected ? canManage : currentUserRole === "owner";
  const connectGitHubUrl = githubAppSlug
    ? isConnected && (currentInstallationId || githubInstallationId)
      ? `https://github.com/settings/installations/${currentInstallationId || githubInstallationId}`
      : githubInstallStartPath(orgId)
    : `/dashboard/${orgSlug}/settings`;
  const activeCount = activeRepos.length;
  const indexingCount = activeRepos.filter((r) => r.ingestionStatus === "indexing").length;
  const readyCount = activeRepos.filter((r) => r.ingestionStatus === "ready").length;

  // Pipeline step states
  const step1State = isConnected ? "done" : "active";
  const step2State = activeCount > 0 ? "done" : isConnected ? "active" : "pending";
  const step3State =
    readyCount > 0
      ? "done"
      : indexingCount > 0
        ? "active"
        : activeCount > 0
          ? "pending"
          : "pending";

  const step1Sublabel = isConnected ? "Connected" : "Action required";
  const step2Sublabel =
    activeCount > 0 ? `${activeCount} active` : isConnected ? "Action required" : undefined;
  const step3Sublabel =
    readyCount > 0
      ? `${readyCount} ready`
      : indexingCount > 0
        ? `${indexingCount} indexing…`
        : undefined;

  // ── Render ─────────────────────────────────────────────────────────────────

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
        {/* ================================================================= */}
        {/* NAV BAR — breadcrumb + live telemetry + controls                  */}
        {/* ================================================================= */}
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

        {/* ================================================================= */}
        {/* HERO CARD — theme-adaptive specular chassis with ambient glow     */}
        {/* ================================================================= */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.05, ease: EASE_OUT_EXPO }}
          className="relative overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/90 p-6 sm:p-8 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.06),0_0_1px_1px_rgba(0,0,0,0.03)] backdrop-blur-2xl transition-[border-color,background-color,box-shadow] duration-300 hover:border-zinc-300 dark:border-white/9 dark:bg-[#0a0b10]/95 dark:shadow-[0_24px_80px_-15px_rgba(0,0,0,0.95),0_0_1px_1px_rgba(255,255,255,0.06)] dark:hover:border-white/15"
          data-testid={isAppNotConnected ? "unconnected-state-card" : "hero-connection-card"}
        >
          {/* Specular Hairline Top Highlight */}
          <div
            className={cn(
              "pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-blue-500/30 to-transparent dark:via-blue-400/40"
            )}
          />

          {/* Ambient Top Glow */}
          <div
            className={cn(
              "pointer-events-none absolute -top-12 left-1/2 size-44 -translate-x-1/2 rounded-full blur-2xl",
              isConnected
                ? "bg-emerald-500/8 dark:bg-emerald-500/12"
                : "bg-blue-500/8 dark:bg-blue-500/12"
            )}
          />

          {/* Top Row: Icon Badge + Heading Block + CTA */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
            <div className="flex items-start gap-4">
              {/* Elevated Badge Chassis */}
              <div
                className={cn(
                  "flex size-12 shrink-0 items-center justify-center rounded-2xl border border-zinc-200/80 bg-linear-to-b from-white to-zinc-100 shadow-[0_4px_12px_-2px_rgba(0,0,0,0.06),inset_0_1px_1px_0_rgba(255,255,255,1)] ring-1 ring-black/5 dark:border-white/12 dark:from-[#161926] dark:to-[#0e1019] dark:shadow-[0_8px_20px_-4px_rgba(0,0,0,0.6),inset_0_1px_1px_0_rgba(255,255,255,0.12)] dark:ring-white/5",
                  isConnected
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-zinc-900 dark:text-zinc-100"
                )}
              >
                <GitHubIcon className="size-6 drop-shadow-[0_2px_8px_rgba(77,133,255,0.35)]" />
              </div>

              {/* Title & Context */}
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="font-sans text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 leading-tight">
                    {isConnected ? "GitHub Connected" : "Connect GitHub Organization"}
                  </h1>

                  {/* Status Pill Badge */}
                  {isConnected ? (
                    <Badge
                      variant="outline"
                      className="gap-1 rounded-full border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400"
                    >
                      <CheckCircle2 className="size-3 text-emerald-500" />
                      <span>Active</span>
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="rounded-full border-zinc-200 bg-zinc-100 px-2 py-0.5 font-mono text-[10px] text-zinc-600 dark:border-white/10 dark:bg-white/5 dark:text-zinc-400"
                    >
                      Not connected
                    </Badge>
                  )}

                  {/* Copyable Installation ID Chip */}
                  {isConnected && (currentInstallationId || githubInstallationId) && (
                    <button
                      type="button"
                      onClick={handleCopyInstallationId}
                      className="group inline-flex items-center gap-1 rounded-md border border-zinc-200/80 bg-zinc-100/70 px-2 py-0.5 font-mono text-[10px] text-zinc-600 hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 transition-colors dark:border-white/8 dark:bg-white/4 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/8 dark:hover:text-zinc-200"
                      title="Click to copy Installation ID"
                    >
                      {copiedId ? (
                        <Check className="size-2.5 text-emerald-500" />
                      ) : (
                        <Copy className="size-2.5 text-zinc-400 group-hover:text-zinc-600 dark:group-hover:text-zinc-300 transition-colors" />
                      )}
                      <span>{`ID: ${currentInstallationId || githubInstallationId}`}</span>
                    </button>
                  )}
                </div>

                <p className="mt-2 font-sans text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed max-w-2xl">
                  {isConnected
                    ? `GitHub App is active for ${orgName}. Activate repositories below to enable autonomous AST indexing, live PR reviews, and multi-agent triage.`
                    : "Grant DevOrbit read access to your repositories. Autonomous agents will extract AST symbols, track dependencies, and review incoming pull requests in real time."}
                </p>
              </div>
            </div>

            {/* Primary Action Button (Desktop Top-Right) */}
            <div className="hidden sm:flex shrink-0 items-center">
              {canConnectGitHub ? (
                <a
                  href={connectGitHubUrl}
                  target={githubAppSlug ? "_blank" : "_self"}
                  rel={githubAppSlug ? "noopener noreferrer" : undefined}
                  onClick={handleConnectClick}
                  className="group relative flex h-10 items-center gap-2 overflow-hidden rounded-xl bg-zinc-900 px-4 text-xs font-semibold text-white shadow-xs transition-all duration-150 hover:bg-zinc-800 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:scale-[0.985] dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                  data-testid="connect-github-cta"
                >
                  {isConnecting ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      <span>Connecting…</span>
                    </>
                  ) : (
                    <>
                      <GitHubIcon className="size-3.5 shrink-0" />
                      <span>{isConnected ? "Configure" : "Connect GitHub"}</span>
                      <ArrowUpRight className="size-3 opacity-60 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </>
                  )}
                </a>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-zinc-200/80 bg-zinc-100/60 p-2.5 text-xs text-zinc-600 dark:border-white/8 dark:bg-white/4 dark:text-zinc-400">
                  <Info className="size-4 shrink-0 text-blue-500" />
                  <span className="text-[11px] leading-tight">
                    {canManage
                      ? "Contact an org owner to connect GitHub."
                      : "You have viewer/contributor access. Only organization Maintainers and Owners can activate new repositories."}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* 3-Step Onboarding Pipeline */}
          <div className="mt-6 pt-5 border-t border-zinc-200/60 dark:border-white/6">
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <PipelineStep
                number={1}
                label="Grant GitHub access"
                sublabel={step1Sublabel}
                state={step1State}
              />
              <PipelineStep
                number={2}
                label="Activate repositories"
                sublabel={step2Sublabel}
                state={step2State}
              />
              <PipelineStep
                number={3}
                label="Auto-index & triage"
                sublabel={step3Sublabel}
                state={step3State}
                isLast
              />
            </div>
          </div>

          {/* Bottom Bar: Mobile CTA + Permissions Disclosure Toggle */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-zinc-200/40 dark:border-white/4">
            {/* Mobile CTA */}
            {canConnectGitHub ? (
              <a
                href={connectGitHubUrl}
                target={githubAppSlug ? "_blank" : "_self"}
                rel={githubAppSlug ? "noopener noreferrer" : undefined}
                onClick={handleConnectClick}
                className="sm:hidden group relative flex h-9 w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-zinc-900 px-4 text-xs font-semibold text-white shadow-xs transition-all hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                data-testid="connect-github-cta-mobile"
              >
                {isConnecting ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Connecting…</span>
                  </>
                ) : (
                  <>
                    <GitHubIcon className="size-3.5 shrink-0" />
                    <span>{isConnected ? "Configure in GitHub" : "Connect GitHub"}</span>
                    <ArrowUpRight className="size-3 opacity-60" />
                  </>
                )}
              </a>
            ) : null}

            {/* Permissions Disclosure Toggle */}
            <button
              type="button"
              onClick={() => setShowPermissions((prev) => !prev)}
              aria-expanded={showPermissions}
              aria-controls={permissionsDisclosureId}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-colors dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-200"
            >
              <ShieldCheck className="size-3.5 text-blue-500 shrink-0" />
              <span>{showPermissions ? "Hide scopes" : "View required scopes"}</span>
              <ChevronDown
                className={cn(
                  "size-3 transition-transform duration-200",
                  showPermissions && "rotate-180"
                )}
              />
            </button>

            {/* Multi-Agent Swarm Intelligence Mesh Pill */}
            <div className="hidden md:flex items-center gap-1.5 font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
              <Sparkles className="size-3 text-blue-500" />
              <span>Multi-Agent Ingestion Engine</span>
            </div>
          </div>

          {/* Collapsible Permissions Disclosure Drawer */}
          <AnimatePresence>
            {showPermissions && (
              <motion.div
                id={permissionsDisclosureId}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
                className="overflow-hidden"
              >
                <div className="mt-4 rounded-2xl border border-zinc-200/70 bg-zinc-50/60 p-4 dark:border-white/8 dark:bg-white/2">
                  <div className="flex items-center justify-between mb-3 pb-2 border-b border-zinc-200/50 dark:border-white/5">
                    <span className="text-[11px] font-semibold text-zinc-900 dark:text-zinc-200 uppercase tracking-wider flex items-center gap-1.5">
                      <ShieldCheck className="size-3.5 text-emerald-500" />
                      Required GitHub App Scopes
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                      Least-privilege security model
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {REQUIRED_PERMISSIONS.map((perm) => {
                      const Icon = perm.icon;
                      return (
                        <div
                          key={perm.name}
                          className="flex gap-3 rounded-xl border border-zinc-200/60 bg-white/80 p-3 shadow-2xs dark:border-white/6 dark:bg-[#0a0b10]/60"
                        >
                          <div className="flex size-7 items-center justify-center rounded-lg border border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5">
                            <Icon className="size-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {perm.name}
                              </span>
                              <span className="font-mono text-[9px] text-zinc-600 dark:text-zinc-400 rounded-md border border-zinc-200/60 bg-zinc-100 px-1.5 py-0.5 dark:border-white/10 dark:bg-white/5">
                                {perm.level}
                              </span>
                            </div>
                            <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                              {perm.purpose}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-3 flex items-center gap-2 pt-2 border-t border-zinc-200/40 text-[10px] text-zinc-500 dark:border-white/5 dark:text-zinc-400">
                    <span className="size-1.5 rounded-full bg-emerald-500 inline-block shrink-0" />
                    <span>
                      Zero code training on private repositories · SOC2 compliant · Encrypted
                      webhooks
                    </span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* ================================================================= */}
        {/* REPOSITORY WORKSPACE PANEL — unified tab control + data tables    */}
        {/* ================================================================= */}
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
              <span>
                Auto-sync polling active ({Math.round(pollingIntervalMs / 1000)}s interval)
              </span>
            </div>
            <div className="flex items-center gap-1.5 sm:hidden">
              <Radio className="size-2.5 text-emerald-500 animate-pulse" />
              <span>
                {lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
          </div>
        </motion.div>
      </div>

      {/* ================================================================= */}
      {/* DEACTIVATION CONFIRMATION DIALOG — high-craft danger modal        */}
      {/* ================================================================= */}
      {deactivatingRepo && (
        <AlertDialog
          open={Boolean(deactivatingRepo)}
          onOpenChange={(open) => !open && setDeactivatingRepo(null)}
        >
          <AlertDialogPortal>
            <AlertDialogBackdrop className="bg-black/60 backdrop-blur-xs" />
            <AlertDialogViewport>
              <AlertDialogPopup
                className="max-w-md rounded-3xl border border-zinc-200/80 bg-white/95 p-6 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-[#0a0b10]/95"
                data-testid="deactivate-dialog"
              >
                <AlertDialogHeader>
                  <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-red-500/20 bg-red-500/10 text-red-600 dark:border-red-500/30 dark:text-red-400">
                    <ShieldAlert className="size-6" />
                  </div>
                  <AlertDialogTitle className="text-center font-sans text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                    Disconnect Repository
                  </AlertDialogTitle>
                  <AlertDialogDescription className="mt-2 text-center font-sans text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    Are you sure you want to disconnect{" "}
                    <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {deactivatingRepo.fullName}
                    </strong>
                    ?
                    <span className="mt-2 block rounded-xl border border-red-500/15 bg-red-50/50 p-3 text-left font-sans text-[11px] text-red-700 dark:border-red-500/20 dark:bg-red-950/30 dark:text-red-300">
                      This will pause active ingestion pipelines, revoke autonomous AI workflow
                      triggers, and soft-delete the repository record in DevOrbit.
                    </span>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="mt-6 flex items-center justify-end gap-2.5">
                  <AlertDialogClose
                    render={
                      <Button
                        variant="outline"
                        disabled={isDeactivating}
                        onClick={() => setDeactivatingRepo(null)}
                        className="rounded-xl font-medium"
                      >
                        Cancel
                      </Button>
                    }
                  />
                  <Button
                    variant="destructive"
                    loading={isDeactivating}
                    disabled={isDeactivating}
                    onClick={handleDeactivateRepo}
                    className="rounded-xl font-semibold bg-red-600 hover:bg-red-700 text-white shadow-xs"
                    data-testid="confirm-deactivate-btn"
                  >
                    Disconnect
                  </Button>
                </AlertDialogFooter>
              </AlertDialogPopup>
            </AlertDialogViewport>
          </AlertDialogPortal>
        </AlertDialog>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-component: Active Repos Table
// ─────────────────────────────────────────────────────────────────────────────

export interface ActiveReposTableProps {
  repos: Repo[];
  isLoading: boolean;
  isConnected: boolean;
  canManage: boolean;
  orgSlug: string;
  onDisconnect: (repo: Repo) => void;
  searchQuery: string;
  availableCount?: number;
  onSwitchToAvailable?: () => void;
}

export function ActiveReposTable({
  repos,
  isLoading,
  isConnected,
  canManage,
  orgSlug,
  onDisconnect,
  searchQuery,
  availableCount,
  onSwitchToAvailable,
}: ActiveReposTableProps) {
  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-zinc-500 dark:text-zinc-400">
        <Spinner className="size-4 text-blue-500" />
        <span className="font-sans text-xs">Loading repositories…</span>
      </div>
    );
  }

  if (repos.length === 0 && searchQuery) {
    return (
      <div className="py-16 text-center" data-testid="no-search-results-notice">
        <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-2xl border border-zinc-200/80 bg-zinc-100/60 dark:border-white/8 dark:bg-white/4">
          <Search className="size-4 text-zinc-400" />
        </div>
        <p className="font-sans text-sm font-medium text-zinc-900 dark:text-zinc-100">
          No active repositories match &ldquo;{searchQuery}&rdquo;
        </p>
        <p className="mt-1 font-sans text-xs text-zinc-500 dark:text-zinc-400">
          Try adjusting your search terms or switch to the Available tab.
        </p>
      </div>
    );
  }

  if (repos.length === 0) {
    return (
      <div className="py-16 text-center" data-testid="empty-active-repos">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-zinc-200/80 bg-linear-to-b from-white to-zinc-100 shadow-xs dark:border-white/10 dark:from-[#161926] dark:to-[#0e1019]">
          <FolderGit2 className="size-5 text-blue-500" />
        </div>
        <p className="font-sans text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {isConnected ? "No repositories activated" : "Connect GitHub to get started"}
        </p>
        <p className="mt-1 font-sans text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto leading-relaxed">
          {isConnected
            ? "Switch to the Available tab to activate your first repository for multi-agent ingestion."
            : "Grant access to your repositories to enable autonomous AST indexing and code triage."}
        </p>
        {isConnected && (availableCount ?? 0) > 0 && onSwitchToAvailable && (
          <div className="mt-4 flex justify-center">
            <Button
              size="sm"
              variant="default"
              onClick={onSwitchToAvailable}
              className="gap-1.5 rounded-xl font-medium"
              data-testid="switch-to-available-btn"
            >
              <GitFork className="size-3.5" />
              <span>{`View Available Repositories (${availableCount})`}</span>
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="divide-y divide-zinc-200/60 dark:divide-white/6">
      {/* Table Header */}
      <div className="grid grid-cols-[1fr_auto_auto_auto] sm:grid-cols-[1fr_150px_130px_90px] items-center gap-3 px-5 py-2.5 bg-zinc-50/60 dark:bg-white/2 text-[11px] font-mono font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
        <span>Repository</span>
        <span className="hidden sm:block">Branch</span>
        <span>Status</span>
        {canManage && <span className="text-right">Action</span>}
      </div>

      {/* Rows */}
      {repos.map((repo) => {
        const repoSlug = repo.fullName.split("/")[1] || repo.fullName;
        const isReady = repo.ingestionStatus === "ready";

        return (
          <div
            key={repo.id}
            className="grid grid-cols-[1fr_auto_auto_auto] sm:grid-cols-[1fr_150px_130px_90px] items-center gap-3 px-5 py-3 hover:bg-zinc-50/80 dark:hover:bg-white/3 transition-colors group"
            data-testid={`active-repo-row-${repo.id}`}
          >
            {/* Repo Identity */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-white shadow-2xs group-hover:border-zinc-300 dark:border-white/8 dark:bg-[#161926] dark:group-hover:border-white/15 transition-colors">
                <GitHubIcon className="size-4 text-zinc-700 dark:text-zinc-300" />
              </div>
              {isReady ? (
                <Link
                  href={`/dashboard/${orgSlug}/repos/${repoSlug}`}
                  className="font-sans text-xs sm:text-sm font-medium text-zinc-900 hover:text-blue-600 dark:text-zinc-100 dark:hover:text-blue-400 transition-colors flex items-center gap-1.5 min-w-0 group-hover:underline underline-offset-4"
                  data-testid={`repo-link-${repo.id}`}
                >
                  <span className="truncate">{repo.fullName}</span>
                  <ExternalLink className="size-3 opacity-0 group-hover:opacity-60 shrink-0 transition-opacity" />
                </Link>
              ) : (
                <span className="font-sans text-xs sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                  {repo.fullName}
                </span>
              )}
            </div>

            {/* Default Branch */}
            <div className="hidden sm:flex items-center gap-1 min-w-0">
              <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200/70 bg-zinc-100/70 px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:border-white/8 dark:bg-white/4 dark:text-zinc-400 max-w-full">
                <GitBranch className="size-3 shrink-0 text-zinc-400" />
                <span className="truncate">{repo.defaultBranch}</span>
              </span>
            </div>

            {/* Status Badge */}
            <div>
              <RepoStatusBadge status={repo.ingestionStatus} />
            </div>

            {/* Actions */}
            {canManage ? (
              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onDisconnect(repo)}
                  className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-all rounded-lg"
                  title="Disconnect repository"
                  data-testid={`disconnect-btn-${repo.id}`}
                >
                  <Trash2 className="size-3.5" />
                  <span className="sr-only">Disconnect {repo.fullName}</span>
                </Button>
              </div>
            ) : (
              <div />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-component: Available Repos Table
// ─────────────────────────────────────────────────────────────────────────────

export interface AvailableReposTableProps {
  repos: AvailableRepo[];
  isLoading: boolean;
  canManage: boolean;
  availableError: string | null;
  unactivatedCount: number;
  activatingRepoId: number | string | null;
  searchQuery: string;
  onActivate: (repo: AvailableRepo) => void;
  onRetry: () => void;
  activeCount?: number;
  connectGitHubUrl?: string;
}

export function AvailableReposTable({
  repos,
  isLoading,
  canManage,
  availableError,
  unactivatedCount,
  activatingRepoId,
  searchQuery,
  onActivate,
  onRetry,
  activeCount,
  connectGitHubUrl,
}: AvailableReposTableProps) {
  if (!canManage) {
    return (
      <div className="flex items-start gap-3 px-6 py-6 text-xs text-zinc-500 dark:text-zinc-400">
        <AlertCircle className="size-4 shrink-0 mt-0.5 text-amber-500" />
        <span>
          You have viewer/contributor access. Only organization Maintainers and Owners can activate
          new repositories.
        </span>
      </div>
    );
  }

  if (availableError) {
    return (
      <div className="flex items-center justify-between gap-4 mx-6 my-6 rounded-2xl border border-red-500/25 bg-red-50/60 p-4 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-950/30 dark:text-red-300">
        <div className="flex items-center gap-2">
          <AlertCircle className="size-4 text-red-500 shrink-0" />
          <span>{availableError}</span>
        </div>
        <Button
          variant="outline"
          size="xs"
          onClick={onRetry}
          className="border-red-500/30 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/40 shrink-0 rounded-xl"
        >
          Retry
        </Button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-zinc-500 dark:text-zinc-400">
        <Spinner className="size-4 text-purple-500" />
        <span className="font-sans text-xs">Fetching repositories from GitHub…</span>
      </div>
    );
  }

  if (unactivatedCount === 0) {
    if ((activeCount ?? 0) === 0) {
      return (
        <div className="py-16 text-center" data-testid="no-repos-found-notice">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <AlertCircle className="size-6" />
          </div>
          <p className="font-sans text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            No repositories found
          </p>
          <p className="mt-1 font-sans text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mx-auto leading-relaxed">
            Ensure your GitHub App installation has been granted access to repositories in your
            GitHub settings.
          </p>
          {connectGitHubUrl && (
            <div className="mt-4 flex justify-center">
              <a
                href={connectGitHubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-500 dark:text-blue-400"
              >
                <span>Configure in GitHub</span>
                <ArrowUpRight className="size-3" />
              </a>
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="py-16 text-center" data-testid="all-activated-notice">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.15)]">
          <CheckCircle2 className="size-6" />
        </div>
        <p className="font-sans text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          All repositories activated
        </p>
        <p className="mt-1 font-sans text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mx-auto leading-relaxed">
          Every accessible repository from your GitHub App installation is already active and
          monitored.
        </p>
      </div>
    );
  }

  if (repos.length === 0 && searchQuery) {
    return (
      <div className="py-16 text-center" data-testid="no-search-results-notice">
        <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-2xl border border-zinc-200/80 bg-zinc-100/60 dark:border-white/8 dark:bg-white/4">
          <Search className="size-4 text-zinc-400" />
        </div>
        <p className="font-sans text-sm font-medium text-zinc-900 dark:text-zinc-100">
          No available repositories match &ldquo;{searchQuery}&rdquo;
        </p>
        <p className="mt-1 font-sans text-xs text-zinc-500 dark:text-zinc-400">
          Check spelling or ensure the repository has been granted in your GitHub App settings.
        </p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-zinc-200/60 dark:divide-white/6">
      {/* Table Header */}
      <div className="grid grid-cols-[1fr_auto_auto] sm:grid-cols-[1fr_150px_120px] items-center gap-3 px-5 py-2.5 bg-zinc-50/60 dark:bg-white/2 text-[11px] font-mono font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
        <span>Repository</span>
        <span className="hidden sm:block">Branch</span>
        <span className="text-right">Action</span>
      </div>

      {/* Rows */}
      {repos.map((repo) => {
        const isActivating = activatingRepoId === repo.github_repo_id;
        return (
          <div
            key={String(repo.github_repo_id)}
            className="grid grid-cols-[1fr_auto_auto] sm:grid-cols-[1fr_150px_120px] items-center gap-3 px-5 py-3 hover:bg-zinc-50/80 dark:hover:bg-white/3 transition-colors group"
            data-testid={`available-repo-row-${repo.github_repo_id}`}
          >
            {/* Repo Identity */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-white shadow-2xs group-hover:border-zinc-300 dark:border-white/8 dark:bg-[#161926] dark:group-hover:border-white/15 transition-colors">
                <GitFork className="size-4 text-zinc-700 dark:text-zinc-300" />
              </div>
              <span className="font-sans text-xs sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                {repo.full_name}
              </span>
            </div>

            {/* Default Branch */}
            <div className="hidden sm:flex items-center gap-1 min-w-0">
              <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200/70 bg-zinc-100/70 px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:border-white/8 dark:bg-white/4 dark:text-zinc-400 max-w-full">
                <GitBranch className="size-3 shrink-0 text-zinc-400" />
                <span className="truncate">{repo.default_branch}</span>
              </span>
            </div>

            {/* Action */}
            <div className="flex justify-end">
              <Button
                size="xs"
                variant="default"
                disabled={isActivating || !canManage}
                loading={isActivating}
                onClick={() => onActivate(repo)}
                data-testid={`activate-btn-${repo.github_repo_id}`}
                className="gap-1.5 font-medium rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white shadow-2xs"
              >
                <Plus className="size-3" />
                <span>Activate</span>
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
