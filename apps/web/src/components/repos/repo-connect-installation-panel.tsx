import { useId, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Info,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { toastManager } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { RepoConnectPipeline } from "./repo-connect-pipeline";
import { RepoConnectPermissions } from "./repo-connect-permissions";
import { EASE_OUT_EXPO } from "./repo-connect-motion";

import { GitHubIcon } from "./repo-connect-github-icon";

/** Displays the installation action, onboarding pipeline and GitHub permission details. */
export function RepoConnectInstallationPanel({
  orgName,
  githubAppSlug,
  installationId,
  isAppNotConnected,
  isConnected,
  isConnecting,
  canManage,
  canConnectGitHub,
  connectGitHubUrl,
  handleConnectClick,
  reducedMotion,
  activeCount,
  readyCount,
  indexingCount,
}: {
  orgName: string;
  githubAppSlug?: string;
  installationId: string | null | undefined;
  isAppNotConnected: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  canManage: boolean;
  canConnectGitHub: boolean;
  connectGitHubUrl: string;
  handleConnectClick: () => void;
  reducedMotion: boolean | null;
  activeCount: number;
  readyCount: number;
  indexingCount: number;
}) {
  const permissionsDisclosureId = useId();
  const [showPermissions, setShowPermissions] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const handleCopyInstallationId = () => {
    const instId = installationId;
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
  return (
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
              {isConnected && installationId && (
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
                  <span>{`ID: ${installationId}`}</span>
                </button>
              )}
            </div>

            <p className="mt-2 font-sans text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed max-w-2xl">
              {isConnected
                ? `GitHub App is active for ${orgName}. Activate repositories below to enable autonomous AST indexing, live PR reviews, and multi-agent triage.`
                : "Grant DevOrbyx read access to your repositories. Autonomous agents will extract AST symbols, track dependencies, and review incoming pull requests in real time."}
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
      <RepoConnectPipeline
        isConnected={isConnected}
        activeCount={activeCount}
        readyCount={readyCount}
        indexingCount={indexingCount}
      />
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

      <RepoConnectPermissions id={permissionsDisclosureId} open={showPermissions} />
    </motion.div>
  );
}
