"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Bot,
  Sparkles,
  GitPullRequest,
  ArrowRight,
  ArrowLeft,
  FileCode2,
  ExternalLink,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useOnboarding } from "./onboarding-context";
import { cn } from "@/lib/utils";

const SAMPLE_PROMPTS = [
  {
    id: "summary",
    title: "Summarize Architecture",
    prompt: "Summarize this codebase architecture, primary feature modules, and technology stack.",
    previewResponse:
      "### Architectural Overview\n- **Application Layer**: Next.js 15+ App Router (`apps/web`) with Server Components and RBAC guards.\n- **Data Layer**: PostgreSQL with Drizzle ORM (`packages/db`) enforcing tenant isolation via compound keys and Row-Level Security.\n- **AI & Ingestion**: Abstract Syntax Tree parser and embeddings pipeline for semantic code symbol linking.\n- **Workflow Automation**: Temporal workflows for durable multi-stage background execution.",
  },
  {
    id: "auth",
    title: "Explain Auth & RBAC Flow",
    prompt:
      "How does the organization RBAC and session authentication system operate across API routes?",
    previewResponse:
      "### RBAC & Security Boundaries\n- **Authentication**: `getServerSession()` verifies session token and resolves user identity.\n- **Authorization HOF**: `withRole(requiredRole, handler)` in `src/lib/api-middlewares.ts` evaluates hierarchical permissions (`owner` > `maintainer` > `contributor` > `viewer`).\n- **Tenant Context**: `extractOrgId()` validates UUID parameters and ensures requests fail closed against unauthorized cross-tenant data access.",
  },
  {
    id: "pr_review",
    title: "PR Review Automation",
    prompt:
      "What automated checks and architectural reviews occur on newly opened GitHub pull requests?",
    previewResponse:
      "### Automated PR Review Engine\n1. **Webhook Ingestion**: Captures `pull_request.opened` and `synchronize` webhook payloads.\n2. **Diff Parsing**: AST symbol extraction locates modified functions, types, and schema files.\n3. **Multi-Agent Evaluation**: AI agents analyze security risks, performance regressions, and architectural boundaries before publishing review comments.",
  },
];

export function StepFirstInteraction() {
  const { org, activeRepos, selectedRepoId, nextStep, prevStep, skipOnboarding, isCompleting } =
    useOnboarding();

  const [activePromptIndex, setActivePromptIndex] = useState(0);

  const currentRepo = activeRepos.find((r) => r.id === selectedRepoId) || activeRepos[0];

  const selectedSample = SAMPLE_PROMPTS[activePromptIndex];

  return (
    <div className="space-y-6" data-testid="onboarding-step-3">
      <div className="relative overflow-hidden rounded-xl border border-hairline bg-panel p-4 sm:p-8">
        {/* Header */}
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg border border-hairline bg-tint-accent text-primary">
              <Bot className="size-4" />
            </div>
            <h1 className="text-display font-medium tracking-display text-text">
              Meet Your Project Brain
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-text-muted">
            DevOrbyx grounds LLM reasoning directly into your repository AST symbols, dependencies,
            and file structures.
          </p>
        </div>

        {/* Selected Repo Pill / Switcher */}
        {currentRepo ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileCode2 className="size-4 shrink-0 text-primary" />
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-text-muted">Active Codebase:</span>
                <span className="font-semibold text-xs text-text truncate">
                  {currentRepo.fullName}
                </span>
                <Badge variant="outline" className="font-mono text-[10px] px-2 py-0.5">
                  {currentRepo.defaultBranch}
                </Badge>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Link
                href={`/dashboard/${org.slug}/repos/${currentRepo.id}/chat`}
                target="_blank"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:text-primary"
              >
                <span>Open Live Repo Chat</span>
                <ExternalLink className="size-3" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-hairline bg-tint-warning p-3.5 text-xs text-warning">
            No active repository selected yet. You can explore the sample queries below or go back
            to activate a repository.
          </div>
        )}

        {/* Interactive Query Demonstration */}
        <div className="mt-6 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-caption font-medium text-text-muted">Select a Sample Query</span>
            <span className="text-[11px] text-text-muted font-mono">Interactive Preview</span>
          </div>

          {/* Quick Prompts Carousel / Pills */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {SAMPLE_PROMPTS.map((item, idx) => {
              const isSelected = activePromptIndex === idx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActivePromptIndex(idx);
                  }}
                  className={cn(
                    "flex flex-col items-start p-3.5 rounded-xl border text-left cursor-pointer",
                    isSelected
                      ? "border-primary bg-tint-accent forced-colors:border-[Highlight]"
                      : "border-hairline bg-surface hover:bg-surface-hover hover:border-hairline"
                  )}
                  aria-pressed={isSelected}
                  data-testid={`sample-prompt-${item.id}`}
                >
                  <span
                    className={cn(
                      "text-xs font-semibold leading-tight",
                      isSelected ? "text-primary" : "text-text"
                    )}
                  >
                    {item.title}
                  </span>
                  <span className="mt-1 text-[11px] text-text-muted line-clamp-2 leading-relaxed">
                    {item.prompt}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Interactive Response Console Box */}
          <div className="relative rounded-xl border border-hairline bg-evidence-surface p-4 sm:p-5 text-text-muted font-mono text-xs overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-hairline pb-3 mb-3">
              <div className="flex items-center gap-2">
                <span className="flex size-2 rounded-full bg-success" />
                <span className="text-[11px] font-semibold text-text-muted">
                  Project Brain Neural Core
                </span>
              </div>
              <span className="text-[10px] text-text-muted">AST Indexed • Grounded</span>
            </div>

            {/* Prompt */}
            <div className="space-y-1 mb-3 text-text-muted">
              <div className="flex items-center gap-1.5 text-primary text-[11px]">
                <Send className="size-3" />
                <span>User Query:</span>
              </div>
              <p className="text-text-muted pl-4 border-l-2 border-hairline">
                &ldquo;{selectedSample.prompt}&rdquo;
              </p>
            </div>

            {/* Output */}
            <div className="space-y-2 pt-2 border-t border-hairline">
              <div className="flex items-center gap-1.5 text-success text-[11px]">
                <Sparkles className="size-3" />
                <span>DevOrbyx Intelligence:</span>
              </div>
              <div className="text-[11px] leading-relaxed text-text-muted whitespace-pre-line pl-4 border-l-2 border-hairline">
                {selectedSample.previewResponse}
              </div>
            </div>
          </div>
        </div>

        {/* PR Review Highlight Card */}
        <div className="mt-6 rounded-xl border border-hairline bg-surface p-4">
          <div className="flex items-start gap-3">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-hairline bg-tint-accent text-primary">
              <GitPullRequest className="size-4" />
            </div>
            <div className="space-y-0.5">
              <h4 className="text-xs font-semibold text-text">
                Automated Pull Request Reviews Enabled
              </h4>
              <p className="text-[11px] text-text-muted leading-relaxed">
                Whenever anyone on your team opens a PR on an active repository, DevOrbyx
                automatically analyzes the diff, checks architectural blast radius, and posts
                structured review findings.
              </p>
            </div>
          </div>
        </div>

        {/* Action Footer */}
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 border-t border-hairline">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={prevStep}
              className="gap-1.5 text-xs"
              data-testid="onboarding-step3-back-btn"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back</span>
            </Button>
            <button
              type="button"
              onClick={skipOnboarding}
              disabled={isCompleting}
              className="text-xs font-medium text-text-muted hover:text-text transition-colors"
              data-testid="skip-onboarding-step3-btn"
            >
              Skip Onboarding
            </button>
          </div>

          <Button
            size="lg"
            onClick={nextStep}
            className="w-full sm:w-auto gap-2 font-semibold text-xs h-11 px-6"
            data-testid="continue-to-step4-btn"
          >
            <span>Next: Complete Setup</span>
            <ArrowRight className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
