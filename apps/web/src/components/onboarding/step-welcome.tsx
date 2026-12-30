"use client";

import React from "react";
import { GitPullRequest, Bot, ArrowRight, ShieldCheck, Cpu, Layers, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useOnboarding } from "./onboarding-context";

const CAPABILITIES = [
  {
    icon: Layers,
    title: "AST Semantic Symbol Graph",
    tag: "Engine",
    description:
      "Builds a live multi-file symbol dependency tree and AST index, understanding cross-file references instantly.",
  },
  {
    icon: GitPullRequest,
    title: "Autonomous PR Architecture Reviews",
    tag: "Real-time",
    description:
      "Automatically analyzes incoming pull requests, surfacing architectural regressions, test coverage gaps, and targeted fixes.",
  },
  {
    icon: Bot,
    title: "Interactive Codebase Intelligence",
    tag: "Chat & Ask",
    description:
      "Ask complex architecture questions with deep repo-wide context, grounded in your exact dependencies and file hierarchies.",
  },
  {
    icon: ShieldCheck,
    title: "Multi-Agent Guardrails & Safety",
    tag: "Governance",
    description:
      "Protects core production modules with configurable blast-radius rules, no-go zones, and deterministic execution checks.",
  },
];

export function StepWelcome() {
  const { org, nextStep, skipOnboarding, isCompleting } = useOnboarding();

  return (
    <div className="space-y-8" data-testid="onboarding-step-1">
      {/* Hero Header Card */}
      <div className="relative overflow-hidden rounded-xl border border-hairline bg-panel p-4 sm:p-8 ">
        <div className="max-w-prose space-y-3">
          <h1 className="text-display font-medium tracking-display text-text">
            Welcome to DevOrbyx
          </h1>

          <p className="text-sm sm:text-base text-text-muted leading-relaxed max-w-2xl mx-auto">
            Connect a repository to review pull requests, triage issues, and ask questions about
            your codebase.
          </p>

          <div className="flex min-w-0 flex-wrap items-center gap-2 pt-2">
            <Badge
              variant="outline"
              className="min-w-0 max-w-full gap-1.5 bg-surface px-2 py-1 text-caption"
            >
              <Terminal className="size-3 text-primary" />
              <span className="min-w-0 truncate" title={org.name}>
                Workspace: {org.name}
              </span>
            </Badge>
            <Badge
              variant="outline"
              className="min-w-0 max-w-full gap-1.5 bg-surface px-2 py-1 text-caption"
            >
              <Cpu className="size-3 text-success" />
              <span className="min-w-0 truncate font-mono">Slug: {org.slug}</span>
            </Badge>
          </div>
        </div>

        {/* Feature Grid */}
        <div className="mt-6 divide-y divide-hairline border-y border-hairline">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div key={cap.title} className="py-4">
                <div className="flex items-start gap-3.5">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-hairline bg-bg text-primary transition-transform">
                    <Icon className="size-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-text">{cap.title}</h3>
                      <span className="rounded-md bg-surface px-1.5 py-0.5 text-meta text-text-muted">
                        {cap.tag}
                      </span>
                    </div>
                    <p className="text-xs text-text-muted leading-relaxed">{cap.description}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Bar */}
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 border-t border-hairline">
          <button
            type="button"
            onClick={skipOnboarding}
            disabled={isCompleting}
            className="text-xs font-medium text-text-muted hover:text-text transition-colors"
            data-testid="skip-onboarding-btn"
          >
            Skip Onboarding
          </button>

          <Button
            size="lg"
            onClick={nextStep}
            className="w-full sm:w-auto gap-2 font-semibold text-xs h-11 px-6"
            data-testid="get-started-btn"
          >
            <span>Get Started</span>
            <ArrowRight className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
