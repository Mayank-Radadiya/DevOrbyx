"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ShieldAlert,
  AlertTriangle,
  Info,
  ExternalLink,
  GitPullRequest,
  FileCode2,
  Clock,
  GitBranch,
  Copy,
  Check,
  Sparkles,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { formatAuditTimestamp } from "@/lib/date-utils";
import { toastManager } from "@/components/ui/toast";
import type { GuardrailViolationLog } from "@/lib/security";

interface ViolationDetailSheetProps {
  violation: GuardrailViolationLog | null;
  orgSlug?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ViolationDetailContent({
  violation,
  orgSlug,
}: {
  violation: GuardrailViolationLog;
  orgSlug?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [isFixing, setIsFixing] = useState(false);
  const [fixStatus, setFixStatus] = useState<string | null>(
    violation.remediationTask?.status || null
  );
  const [fixPrUrl, setFixPrUrl] = useState<string | null>(violation.remediationTask?.prUrl || null);

  const handleCopyCode = () => {
    if (violation.codeSnippet) {
      navigator.clipboard.writeText(violation.codeSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleFixWithAi = async () => {
    if (!violation.repoId || !violation.orgId) return;
    setIsFixing(true);
    try {
      const res = await fetch(
        `/api/orgs/${violation.orgId}/repos/${violation.repoId}/remediations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guardrailLogId: violation.id }),
        }
      );
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        task?: { status: string; prUrl?: string | null };
        status?: string;
      };

      if (res.status === 201 || res.status === 200 || res.status === 409) {
        setFixStatus(data.task?.status || data.status || "generating");
        if (data.task?.prUrl) setFixPrUrl(data.task.prUrl);
        toastManager.add({
          title: "Auto-Remediation Triggered",
          description: "AI agent is analyzing the violation and generating a pull request.",
          type: "success",
        });
      } else {
        toastManager.add({
          title: "Could not trigger fix",
          description: data.error || "Permission denied or internal error.",
          type: "error",
        });
      }
    } catch {
      toastManager.add({
        title: "Network error",
        description: "Failed to connect to auto-remediation service.",
        type: "error",
      });
    } finally {
      setIsFixing(false);
    }
  };

  const getSeverityBadge = (severity: string) => {
    switch (severity) {
      case "critical":
      case "strict":
        return (
          <Badge variant="destructive" className="flex items-center gap-1 font-semibold">
            <ShieldAlert className="size-3" />
            <span>Critical</span>
          </Badge>
        );
      case "warning":
        return (
          <Badge
            variant="outline"
            className="flex items-center gap-1 border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold"
          >
            <AlertTriangle className="size-3" />
            <span>Warning</span>
          </Badge>
        );
      default:
        return (
          <Badge
            variant="secondary"
            className="flex items-center gap-1 bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold"
          >
            <Info className="size-3" />
            <span>Info</span>
          </Badge>
        );
    }
  };

  const prFileLink =
    violation.prUrl && violation.filePath
      ? `${violation.prUrl}/files#diff-${violation.filePath}${
          violation.lineNumber ? `R${violation.lineNumber}` : ""
        }`
      : violation.prUrl || null;

  const targetSlug = orgSlug || violation.orgId;
  const remediationsDashboardUrl = violation.repoId
    ? `/dashboard/${targetSlug}/repos/${violation.repoId}/remediations`
    : null;

  return (
    <div className="space-y-6" data-testid="violation-detail-content">
      <div className="space-y-2 border-b border-border/60 pb-4">
        <div className="flex items-center justify-between gap-2">
          {getSeverityBadge(violation.severity)}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="size-3.5" />
            <span>{formatAuditTimestamp(violation.createdAt)}</span>
          </div>
        </div>
        <h3 className="text-xl font-bold tracking-tight text-foreground text-left">
          {violation.guardrailName}
        </h3>
        <p className="text-xs text-muted-foreground text-left">
          Policy violation captured during automated Project Brain pull request verification.
        </p>
      </div>

      {/* Metadata Section */}
      <div className="grid grid-cols-1 gap-3 rounded-lg border border-border/80 bg-muted/30 p-4 text-xs sm:grid-cols-2">
        <div>
          <span className="text-muted-foreground font-medium">Repository:</span>
          <div className="flex items-center gap-1.5 font-medium text-foreground mt-0.5">
            <GitBranch className="size-3.5 text-muted-foreground" />
            <span>{violation.repoName}</span>
          </div>
        </div>

        <div>
          <span className="text-muted-foreground font-medium">Pull Request:</span>
          <div className="flex items-center gap-1.5 font-medium mt-0.5">
            {violation.prNumber ? (
              <a
                href={
                  violation.prUrl ||
                  `https://github.com/${violation.repoName}/pull/${violation.prNumber}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                <GitPullRequest className="size-3.5" />
                <span>{`PR #${violation.prNumber}`}</span>
                <ExternalLink className="size-3" />
              </a>
            ) : (
              <span className="text-muted-foreground">N/A (Push scan)</span>
            )}
          </div>
        </div>

        {violation.filePath && (
          <div className="sm:col-span-2">
            <span className="text-muted-foreground font-medium">File Location:</span>
            <div className="flex items-center gap-1.5 mt-0.5">
              <FileCode2 className="size-3.5 text-muted-foreground" />
              {prFileLink ? (
                <a
                  href={prFileLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-primary hover:underline truncate"
                >
                  {violation.filePath}
                  {violation.lineNumber ? `:${violation.lineNumber}` : ""}
                </a>
              ) : (
                <span className="font-mono text-foreground">
                  {violation.filePath}
                  {violation.lineNumber ? `:${violation.lineNumber}` : ""}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Detailed Explanation / Message */}
      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-foreground">Violation Explanation</h4>
        <div className="rounded-lg border border-border/80 bg-card p-4 text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
          {violation.message}
        </div>
      </div>

      {/* Code Snippet (if captured) */}
      {violation.codeSnippet && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-foreground">Violating Code Snippet</h4>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-muted-foreground hover:text-foreground"
              onClick={handleCopyCode}
            >
              {copied ? (
                <>
                  <Check className="size-3.5 mr-1 text-emerald-500" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="size-3.5 mr-1" />
                  Copy
                </>
              )}
            </Button>
          </div>
          <div className="relative rounded-lg border border-border/80 bg-zinc-950 p-4 font-mono text-xs text-zinc-100 dark:bg-zinc-900 overflow-x-auto">
            <pre>
              <code>{violation.codeSnippet}</code>
            </pre>
          </div>
        </div>
      )}

      {/* Auto-Remediation & Action Section */}
      <div className="space-y-3 pt-2">
        {/* Fix with AI Action */}
        {violation.repoId && (
          <div>
            {fixStatus === "generating" || fixStatus === "pending" ? (
              <div
                className="flex flex-col gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 p-3.5 text-xs text-blue-700 dark:text-blue-300"
                data-testid="remediation-generating-banner"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <Loader2 className="size-4 animate-spin text-blue-600 dark:text-blue-400" />
                  <span>AI Auto-Remediation In Progress</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  The agent is preparing a fix branch and generating a GitHub Pull Request.
                </p>
                {remediationsDashboardUrl && (
                  <Link
                    href={remediationsDashboardUrl}
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline pt-1 text-xs"
                    data-testid="view-remediations-link"
                  >
                    <span>Track on Remediations Dashboard</span>
                    <ExternalLink className="size-3" />
                  </Link>
                )}
              </div>
            ) : fixStatus === "committed" ? (
              <div
                className="flex flex-col gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-700 dark:text-emerald-300"
                data-testid="remediation-committed-banner"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Fix Committed via Pull Request</span>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  {fixPrUrl && (
                    <Button
                      variant="outline"
                      size="sm"
                      render={<a href={fixPrUrl} target="_blank" rel="noopener noreferrer" />}
                      className="h-8 text-xs font-medium border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
                    >
                      <GitPullRequest className="size-3.5 mr-1" />
                      View Fix PR
                      <ExternalLink className="size-3 ml-1" />
                    </Button>
                  )}
                  {remediationsDashboardUrl && (
                    <Link
                      href={remediationsDashboardUrl}
                      className="text-xs text-muted-foreground hover:text-foreground font-medium underline ml-2"
                    >
                      Remediations
                    </Link>
                  )}
                </div>
              </div>
            ) : (
              <Button
                variant="default"
                className="w-full"
                disabled={isFixing}
                onClick={handleFixWithAi}
                data-testid={`fix-with-ai-btn-${violation.id}`}
              >
                {isFixing ? (
                  <>
                    <Loader2 className="size-4 mr-2 animate-spin" />
                    <span>Triggering Auto-Fix Agent...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="size-4 mr-2 text-yellow-300" />
                    <span>Fix with AI</span>
                  </>
                )}
              </Button>
            )}
          </div>
        )}

        {/* GitHub Direct Link Button */}
        {violation.prUrl && (
          <Button
            variant="outline"
            className="w-full"
            render={<a href={violation.prUrl} target="_blank" rel="noopener noreferrer" />}
          >
            <GitPullRequest className="size-4 mr-2" />
            View Pull Request on GitHub
            <ExternalLink className="size-3.5 ml-1.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

export function ViolationDetailSheet({
  violation,
  orgSlug,
  open,
  onOpenChange,
}: ViolationDetailSheetProps) {
  if (!violation) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full max-w-xl sm:max-w-xl p-6 overflow-y-auto"
        data-testid="violation-detail-sheet"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>{violation.guardrailName}</SheetTitle>
          <SheetDescription>Violation detail sheet</SheetDescription>
        </SheetHeader>
        <ViolationDetailContent violation={violation} orgSlug={orgSlug} />
      </SheetContent>
    </Sheet>
  );
}
