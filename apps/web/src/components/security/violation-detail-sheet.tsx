"use client";

import React, { useState } from "react";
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
} from "lucide-react";
import { formatAuditTimestamp } from "@/lib/date-utils";
import type { GuardrailViolationLog } from "@/lib/security";

interface ViolationDetailSheetProps {
  violation: GuardrailViolationLog | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ViolationDetailContent({ violation }: { violation: GuardrailViolationLog }) {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = () => {
    if (violation.codeSnippet) {
      navigator.clipboard.writeText(violation.codeSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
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

      {/* GitHub Direct Link Button */}
      {violation.prUrl && (
        <div className="pt-2">
          <Button
            variant="default"
            className="w-full"
            render={<a href={violation.prUrl} target="_blank" rel="noopener noreferrer" />}
          >
            <GitPullRequest className="size-4 mr-2" />
            View Pull Request on GitHub
            <ExternalLink className="size-3.5 ml-1.5" />
          </Button>
        </div>
      )}
    </div>
  );
}

export function ViolationDetailSheet({ violation, open, onOpenChange }: ViolationDetailSheetProps) {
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
        <ViolationDetailContent violation={violation} />
      </SheetContent>
    </Sheet>
  );
}
