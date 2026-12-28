"use client";

import React from "react";
import {
  Sparkles,
  Rocket,
  ArrowRight,
  ArrowLeft,
  FolderGit2,
  GitPullRequest,
  ShieldCheck,
  Loader2,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useOnboarding } from "./onboarding-context";

export function StepFinish() {
  const { org, activeRepos, completeOnboarding, isCompleting, prevStep } = useOnboarding();

  return (
    <div className="space-y-6" data-testid="onboarding-step-4">
      <div className="relative overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/90 p-6 sm:p-10 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.06)] backdrop-blur-2xl text-center space-y-6 dark:border-white/10 dark:bg-[#0a0b10]/95 dark:shadow-[0_24px_80px_-15px_rgba(0,0,0,0.9)]">
        {/* Ambient Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full bg-emerald-500/15 blur-3xl dark:bg-emerald-500/25"
        />

        {/* Celebration Badge & Icon */}
        <div className="relative z-10 mx-auto flex size-16 items-center justify-center rounded-3xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 shadow-[0_0_30px_rgba(16,185,129,0.3)]">
          <Sparkles className="size-8" />
        </div>

        <div className="relative z-10 max-w-xl mx-auto space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            You&apos;re All Set!
          </h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Your workspace is fully configured. DevOrbyx is standing by to assist with pull request
            reviews, issue triages, and deep codebase inquiries.
          </p>
        </div>

        {/* Setup Summary Card */}
        <div className="relative z-10 max-w-lg mx-auto rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-5 text-left space-y-3 dark:border-white/8 dark:bg-white/3">
          <div className="flex items-center justify-between border-b border-zinc-200/60 pb-3 dark:border-white/6">
            <span className="text-xs font-mono text-zinc-500">Workspace Summary</span>
            <Badge
              variant="outline"
              className="font-mono text-[10px] bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
            >
              Ready
            </Badge>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                <Building2 className="size-3.5 text-blue-500" />
                <span>Organization</span>
              </span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{org.name}</span>
            </div>

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                <FolderGit2 className="size-3.5 text-blue-500" />
                <span>Active Repositories</span>
              </span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {activeRepos.length} connected
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                <GitPullRequest className="size-3.5 text-purple-500" />
                <span>Automated PR Reviews</span>
              </span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">Enabled</span>
            </div>

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                <ShieldCheck className="size-3.5 text-emerald-500" />
                <span>Multi-Agent Guardrails</span>
              </span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">Active</span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="relative z-10 pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={prevStep}
            disabled={isCompleting}
            className="w-full sm:w-auto gap-1.5 text-xs"
            data-testid="onboarding-step4-back-btn"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back</span>
          </Button>

          <Button
            size="lg"
            onClick={completeOnboarding}
            disabled={isCompleting}
            className="w-full sm:w-auto gap-2 bg-emerald-600 text-white hover:bg-emerald-500 font-semibold text-xs h-11 px-8 shadow-lg shadow-emerald-500/20 transition-all active:scale-[0.98]"
            data-testid="launch-dashboard-btn"
          >
            {isCompleting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>Initializing Dashboard...</span>
              </>
            ) : (
              <>
                <Rocket className="size-4" />
                <span>Launch Dashboard</span>
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
