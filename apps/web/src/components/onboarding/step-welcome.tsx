"use client";

import React from "react";
import {
  Sparkles,
  GitPullRequest,
  Bot,
  ArrowRight,
  ShieldCheck,
  Cpu,
  Layers,
  Terminal,
} from "lucide-react";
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
      <div className="relative overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/90 p-6 sm:p-10 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.06)] backdrop-blur-2xl transition-all duration-300 dark:border-white/10 dark:bg-[#0a0b10]/95 dark:shadow-[0_24px_80px_-15px_rgba(0,0,0,0.9)]">
        {/* Ambient Top Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full bg-blue-500/10 blur-3xl dark:bg-blue-500/20"
        />

        <div className="relative z-10 max-w-3xl mx-auto text-center space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3.5 py-1 text-xs font-semibold text-blue-600 dark:text-blue-400 shadow-xs">
            <Sparkles className="size-3.5" />
            <span>DevOrbit Workspace Onboarding</span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 leading-tight">
            Welcome to{" "}
            <span className="text-transparent bg-clip-text bg-linear-to-r from-blue-600 via-indigo-500 to-cyan-500 dark:from-blue-400 dark:via-indigo-300 dark:to-cyan-300">
              DevOrbit
            </span>
          </h1>

          <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-2xl mx-auto">
            Your high-craft AI development companion. DevOrbit turns raw codebases into an
            intelligent, living Project Brain that continuously reviews pull requests, triages
            issues, and answers deep architectural questions.
          </p>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <Badge
              variant="outline"
              className="font-mono text-xs gap-1.5 px-3 py-1 bg-zinc-50 dark:bg-white/5"
            >
              <Terminal className="size-3 text-blue-500" />
              <span>Workspace: {org.name}</span>
            </Badge>
            <Badge
              variant="outline"
              className="font-mono text-xs gap-1.5 px-3 py-1 bg-zinc-50 dark:bg-white/5"
            >
              <Cpu className="size-3 text-emerald-500" />
              <span>Slug: {org.slug}</span>
            </Badge>
          </div>
        </div>

        {/* Feature Grid */}
        <div className="relative z-10 mt-10 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.title}
                className="group relative rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-5 transition-all duration-200 hover:border-zinc-300 hover:bg-white dark:border-white/8 dark:bg-white/3 dark:hover:border-white/15 dark:hover:bg-white/6"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-white text-blue-600 shadow-xs dark:border-white/10 dark:bg-white/5 dark:text-blue-400 group-hover:scale-105 transition-transform">
                    <Icon className="size-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {cap.title}
                      </h3>
                      <span className="rounded-md bg-zinc-200/60 px-1.5 py-0.5 font-mono text-[9px] font-medium text-zinc-600 dark:bg-white/10 dark:text-zinc-400">
                        {cap.tag}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      {cap.description}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Bar */}
        <div className="relative z-10 mt-8 flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 border-t border-zinc-200/60 dark:border-white/8">
          <button
            type="button"
            onClick={skipOnboarding}
            disabled={isCompleting}
            className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors"
            data-testid="skip-onboarding-btn"
          >
            Skip Onboarding
          </button>

          <Button
            size="lg"
            onClick={nextStep}
            className="w-full sm:w-auto gap-2 bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white font-semibold text-xs h-11 px-6 shadow-md transition-all active:scale-[0.98]"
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
