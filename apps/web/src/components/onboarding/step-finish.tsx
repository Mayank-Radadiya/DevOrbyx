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
      <div className="relative overflow-hidden rounded-xl border border-hairline bg-panel p-4 sm:p-8 text-center space-y-6">
        {/* Celebration Badge & Icon */}
        <div className="mx-auto flex size-16 items-center justify-center rounded-xl border border-hairline bg-tint-success text-success">
          <Sparkles className="size-8" />
        </div>

        <div className="max-w-xl mx-auto space-y-2">
          <h1 className="text-display font-medium tracking-display text-text">
            You&apos;re All Set!
          </h1>
          <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
            Your workspace is fully configured. DevOrbyx is standing by to assist with pull request
            reviews, issue triages, and deep codebase inquiries.
          </p>
        </div>

        {/* Setup Summary Card */}
        <div className="max-w-lg mx-auto rounded-xl border border-hairline bg-surface p-5 text-left space-y-3">
          <div className="flex items-center justify-between border-b border-hairline pb-3">
            <span className="text-xs font-mono text-text-muted">Workspace Summary</span>
            <Badge
              variant="outline"
              className="font-mono text-[10px] bg-tint-success text-success border-hairline"
            >
              Ready
            </Badge>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-text-muted">
                <Building2 className="size-3.5 text-primary" />
                <span>Organization</span>
              </span>
              <span className="min-w-0 truncate font-medium text-text" title={org.name}>
                {org.name}
              </span>
            </div>

            <div className="flex min-w-0 items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-text-muted">
                <FolderGit2 className="size-3.5 text-primary" />
                <span>Active Repositories</span>
              </span>
              <span className="font-semibold text-text">{activeRepos.length} connected</span>
            </div>

            <div className="flex min-w-0 items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-text-muted">
                <GitPullRequest className="size-3.5 text-primary" />
                <span>Automated PR Reviews</span>
              </span>
              <span className="font-semibold text-success">Enabled</span>
            </div>

            <div className="flex min-w-0 items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-text-muted">
                <ShieldCheck className="size-3.5 text-success" />
                <span>Multi-Agent Guardrails</span>
              </span>
              <span className="font-semibold text-success">Active</span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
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
            className="w-full sm:w-auto gap-2 font-semibold text-xs h-11 px-8"
            data-testid="launch-dashboard-btn"
          >
            {isCompleting ? (
              <>
                <Loader2 className="size-4 motion-safe:animate-spin" />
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
