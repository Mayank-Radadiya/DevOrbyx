"use client";

import React, { useState, type RefObject } from "react";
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
import { toastManager } from "@/components/ui/toast";
import { normalizeSeverity, type GuardrailViolationLog } from "@/lib/security";

interface ViolationDetailSheetProps {
  violation: GuardrailViolationLog | null;
  orgSlug?: string;
  canManageGuardrails: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus?: RefObject<HTMLElement | null>;
}

const violationDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

/** Shows the recorded finding time on the same clock in the ledger and evidence. */
export function ViolationTimestamp({ value }: { value: string }) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return <time dateTime={date.toISOString()}>{violationDate.format(date)} UTC</time>;
}

/** Names severity alongside the shared status color and icon. */
export function ViolationSeverityBadge({ severity }: { severity: string }) {
  const norm = normalizeSeverity(severity);
  if (norm === "critical" || norm === "strict") {
    return <Badge variant="error" data-testid="badge-critical"><ShieldAlert aria-hidden="true" />Critical</Badge>;
  }
  if (norm === "warning") {
    return <Badge variant="warning" data-testid="badge-warning"><AlertTriangle aria-hidden="true" />Warning</Badge>;
  }
  return <Badge variant="info" data-testid="badge-info"><Info aria-hidden="true" />Info</Badge>;
}

/** Presents recorded violation evidence and its remediation controls. */
export function ViolationDetailContent({
  violation,
  orgSlug,
  canManageGuardrails,
}: {
  violation: GuardrailViolationLog;
  orgSlug?: string;
  canManageGuardrails: boolean;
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
    if (!canManageGuardrails || !violation.repoId || !violation.orgId) return;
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
    <div className="min-w-0 space-y-6" data-testid="violation-detail-content">
      <div className="space-y-2 border-b border-hairline pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ViolationSeverityBadge severity={violation.severity} />
          <div className="flex items-center gap-1.5 text-caption text-text-muted tabular-nums">
            <Clock aria-hidden="true" className="size-3.5" />
            <ViolationTimestamp value={violation.createdAt} />
          </div>
        </div>
        <h3 className="text-section font-medium tracking-tight text-text wrap-anywhere">
          {violation.guardrailName}
        </h3>
        <p className="text-caption text-text-muted">
          Policy violation captured during automated Project Brain pull request verification.
        </p>
      </div>

      {/* Metadata Section */}
      <div className="grid grid-cols-1 gap-3 rounded-lg border border-hairline bg-surface p-4 text-caption sm:grid-cols-2">
        <div className="min-w-0">
          <span className="text-text-muted font-medium">Repository</span>
          <div className="flex items-center gap-1.5 font-medium text-foreground mt-0.5">
            <GitBranch aria-hidden="true" className="size-3.5 text-muted-foreground" />
            <span className="min-w-0 truncate" title={violation.repoName}>{violation.repoName}</span>
          </div>
        </div>

        <div>
          <span className="text-muted-foreground font-medium">Pull request</span>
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
                <GitPullRequest aria-hidden="true" className="size-3.5" />
                <span>{`PR #${violation.prNumber}`}</span>
                <ExternalLink aria-hidden="true" className="size-3" />
              </a>
            ) : (
              <span className="text-muted-foreground">N/A (Push scan)</span>
            )}
          </div>
        </div>

        {violation.filePath && (
          <div className="min-w-0 sm:col-span-2">
            <span className="text-muted-foreground font-medium">File location</span>
            <div className="flex items-center gap-1.5 mt-0.5">
              <FileCode2 aria-hidden="true" className="size-3.5 text-muted-foreground" />
              {prFileLink ? (
                <a
                  href={prFileLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 font-mono text-primary hover:underline wrap-anywhere"
                >
                  {violation.filePath}
                  {violation.lineNumber ? `:${violation.lineNumber}` : ""}
                </a>
              ) : (
                <span className="min-w-0 font-mono text-text wrap-anywhere">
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
        <div className="rounded-lg border border-hairline bg-panel p-4 text-ui text-text leading-relaxed whitespace-pre-wrap wrap-anywhere">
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
                  <Check aria-hidden="true" className="size-3.5 mr-1 text-success" />
                  Copied
                </>
              ) : (
                <>
                  <Copy aria-hidden="true" className="size-3.5 mr-1" />
                  Copy
                </>
              )}
            </Button>
          </div>
          <div role="region" aria-label="Violating code" tabIndex={0} className="relative rounded-lg border border-hairline bg-evidence-surface p-4 font-mono text-caption text-text overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring">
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
                className="flex flex-col gap-2 rounded-lg border border-hairline bg-tint-accent p-4 text-ui text-text"
                data-testid="remediation-generating-banner"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin text-primary" />
                  <span>AI Auto-Remediation In Progress</span>
                </div>
                <p className="text-caption text-muted-foreground">
                  The agent is preparing a fix branch and generating a GitHub Pull Request.
                </p>
                {remediationsDashboardUrl && (
                  <Link
                    href={remediationsDashboardUrl}
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline pt-1 text-xs"
                    data-testid="view-remediations-link"
                  >
                    <span>Track on Remediations Dashboard</span>
                    <ExternalLink aria-hidden="true" className="size-3" />
                  </Link>
                )}
              </div>
            ) : fixStatus === "committed" ? (
              <div
                className="flex flex-col gap-2 rounded-lg border border-hairline bg-tint-success p-4 text-ui text-text"
                data-testid="remediation-committed-banner"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 aria-hidden="true" className="size-4 text-success" />
                  <span>Fix Committed via Pull Request</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {fixPrUrl && (
                    <Button
                      variant="outline"
                      size="sm"
                      render={<a href={fixPrUrl} target="_blank" rel="noopener noreferrer" />}
                      className="font-medium"
                    >
                      <GitPullRequest aria-hidden="true" className="size-3.5 mr-1" />
                      View Fix PR
                      <ExternalLink aria-hidden="true" className="size-3 ml-1" />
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
            ) : canManageGuardrails ? (
              <Button
                variant="default"
                className="w-full"
                disabled={isFixing}
                onClick={handleFixWithAi}
                data-testid={`fix-with-ai-btn-${violation.id}`}
              >
                {isFixing ? (
                  <>
                    <Loader2 aria-hidden="true" className="size-4 mr-2 motion-safe:animate-spin" />
                    <span>Triggering Auto-Fix Agent…</span>
                  </>
                ) : (
                  <>
                    <Sparkles aria-hidden="true" className="size-4 mr-2" />
                    <span>Fix with AI</span>
                  </>
                )}
              </Button>
            ) : null}
          </div>
        )}

        {/* GitHub Direct Link Button */}
        {violation.prUrl && (
          <Button
            variant="outline"
            className="w-full"
            render={<a href={violation.prUrl} target="_blank" rel="noopener noreferrer" />}
          >
            <GitPullRequest aria-hidden="true" className="size-4 mr-2" />
            View Pull Request on GitHub
            <ExternalLink aria-hidden="true" className="size-3.5 ml-1.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

/** Opens the evidence in a dismissible sheet and restores the invoking control. */
export function ViolationDetailSheet({
  violation,
  orgSlug,
  canManageGuardrails,
  open,
  onOpenChange,
  returnFocus,
}: ViolationDetailSheetProps) {
  if (!violation) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full max-w-xl overscroll-contain px-4 pb-6 pt-12 motion-reduce:transition-none sm:px-6"
        finalFocus={returnFocus}
        data-testid="violation-detail-sheet"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>{violation.guardrailName}</SheetTitle>
          <SheetDescription>Violation detail sheet</SheetDescription>
        </SheetHeader>
        <ViolationDetailContent
          violation={violation}
          orgSlug={orgSlug}
          canManageGuardrails={canManageGuardrails}
        />
      </SheetContent>
    </Sheet>
  );
}
