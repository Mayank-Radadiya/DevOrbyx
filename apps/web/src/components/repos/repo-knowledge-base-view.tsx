"use client";

import { useEffect, useState, useTransition } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Database,
  Layers,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress, ProgressIndicator, ProgressTrack } from "@/components/ui/progress";
import { toastManager } from "@/components/ui/toast";
import { handleApiError } from "@/lib/utils/error-handler";

export type IndexingStatusType = "unindexed" | "indexing" | "synced" | "error";

interface RepoKnowledgeBaseViewProps {
  orgId: string;
  repoId: string;
  canManage: boolean;
  initialStatus?: string;
  lastSyncedAt?: string | null;
  initialChunkCount?: number;
}

function normalizeStatus(rawStatus?: string): IndexingStatusType {
  const s = rawStatus?.toLowerCase().trim();
  if (s === "ready" || s === "synced") return "synced";
  if (s === "indexing") return "indexing";
  if (s === "error") return "error";
  return "unindexed";
}

export function RepoKnowledgeBaseView({
  orgId,
  repoId,
  canManage,
  initialStatus = "pending",
  lastSyncedAt: initialLastSyncedAt = null,
  initialChunkCount = 0,
}: RepoKnowledgeBaseViewProps) {
  const [status, setStatus] = useState<IndexingStatusType>(() => normalizeStatus(initialStatus));
  const [lastSync, setLastSync] = useState<string | null>(initialLastSyncedAt);
  const [chunkCount, setChunkCount] = useState<number>(initialChunkCount);
  const [isReindexing, setIsReindexing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Polling effect while indexing
  useEffect(() => {
    if (status !== "indexing") return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/index`);
        if (!res.ok) return;
        const data = await res.json();
        const current = normalizeStatus(data.indexingStatus || data.status);
        setStatus(current);
        if (data.lastSyncedAt) setLastSync(data.lastSyncedAt);
        if (typeof data.chunkCount === "number") setChunkCount(data.chunkCount);

        if (current === "synced") {
          toastManager.add({
            title: "Codebase Indexing Complete",
            description: `Successfully indexed ${data.chunkCount || chunkCount} code chunks.`,
            type: "success",
          });
        } else if (current === "error") {
          toastManager.add({
            title: "Indexing Failed",
            description: "Encountered an error during repository vector indexing.",
            type: "error",
          });
        }
      } catch (err) {
        console.debug("Error polling index status:", err);
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [orgId, repoId, status, chunkCount]);

  async function handleForceReindex() {
    if (!canManage || status === "indexing" || isReindexing) return;
    setError(null);
    setIsReindexing(true);

    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/index`, {
        method: "POST",
      });

      if (!res.ok) {
        const errMsg = await handleApiError("Failed to trigger re-index", res);
        setError(errMsg);
        toastManager.add({
          title: "Could not trigger re-index",
          description: errMsg,
          type: "error",
        });
        return;
      }

      setStatus("indexing");
      toastManager.add({
        title: "Re-indexing Started",
        description: "Vector database ingestion workflow has been queued.",
        type: "info",
      });
    } catch {
      const errMsg = await handleApiError("Failed to trigger re-index");
      setError(errMsg);
      toastManager.add({
        title: "Could not trigger re-index",
        description: errMsg,
        type: "error",
      });
    } finally {
      setIsReindexing(false);
    }
  }

  const formattedDate = lastSync
    ? `${new Date(lastSync).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone: "UTC",
      })} UTC`
    : "Never";

  return (
    <Card variant="outline" data-testid="repo-knowledge-base-section">
      <CardHeader className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-section font-medium">
              <Database className="size-4 text-text-muted" />
              Knowledge Base
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Vector database indexing (RAG) empowers the AI Reviewer and Auto-Remediation engines
              with architectural understanding across the entire codebase.
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            {status === "synced" && (
              <Badge
                variant="outline"
                className="border-hairline bg-tint-success text-success gap-1.5"
                data-testid="indexing-status-badge"
              >
                <CheckCircle2 className="size-3.5" />
                <span>Synced</span>
              </Badge>
            )}
            {status === "indexing" && (
              <Badge
                variant="outline"
                className="border-hairline bg-tint-accent text-primary gap-1.5 animate-pulse motion-reduce:animate-none"
                data-testid="indexing-status-badge"
              >
                <RefreshCw className="size-3.5 animate-spin motion-reduce:animate-none" />
                <span>Indexing...</span>
              </Badge>
            )}
            {status === "unindexed" && (
              <Badge
                variant="outline"
                className="border-hairline bg-tint-warning text-warning gap-1.5"
                data-testid="indexing-status-badge"
              >
                <Database className="size-3.5" />
                <span>Unindexed</span>
              </Badge>
            )}
            {status === "error" && (
              <Badge
                variant="outline"
                className="border-destructive/30 bg-destructive/10 text-destructive gap-1.5"
                data-testid="indexing-status-badge"
              >
                <AlertCircle className="size-3.5" />
                <span>Sync Error</span>
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {status === "indexing" && (
          <div className="rounded-lg border border-hairline bg-tint-accent p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-primary font-medium">
              <span className="flex items-center gap-1.5">
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
                Vectorizing repository codebase...
              </span>
              <span>In Progress</span>
            </div>
            <Progress value={null} className="h-1.5">
              <ProgressTrack className="bg-tint-accent">
                <ProgressIndicator className="bg-primary animate-indeterminate motion-reduce:animate-none" />
              </ProgressTrack>
            </Progress>
            <p className="text-[11px] text-muted-foreground">
              Filtering files, chunking AST syntax trees, generating text-embedding-3-small vectors,
              and updating HNSW index.
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex items-center gap-3 min-w-0 border-s border-hairline ps-3">
            <div className="rounded-full bg-primary/10 p-2 text-primary">
              <Clock className="size-4" />
            </div>
            <div className="space-y-0.5">
              <p className="text-xs text-muted-foreground font-medium">Last synced</p>
              <p
                className="text-ui font-medium tabular-nums text-text"
                data-testid="last-synced-timestamp"
              >
                {formattedDate}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 min-w-0 border-s border-hairline ps-3">
            <div className="rounded-full bg-primary/10 p-2 text-primary">
              <Layers className="size-4" />
            </div>
            <div className="space-y-0.5">
              <p className="text-xs text-muted-foreground font-medium">Indexed code chunks</p>
              <p
                className="text-ui font-medium tabular-nums text-text"
                data-testid="indexed-chunks-count"
              >
                {chunkCount.toLocaleString()} {chunkCount === 1 ? "chunk" : "chunks"}
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-md border border-destructive/20 bg-destructive/10 p-3 text-xs text-destructive flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-hairline">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Sparkles className="size-3.5 text-primary" />
            <span>Automatic incremental sync triggers on push to default branch.</span>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => startTransition(() => void handleForceReindex())}
            disabled={!canManage || status === "indexing" || isReindexing || isPending}
            data-testid="force-reindex-button"
            className="gap-2"
          >
            {isReindexing || isPending ? (
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            <span>Force Re-index</span>
          </Button>
        </div>

        {!canManage && (
          <p className="text-muted-foreground text-xs">
            You need maintainer or owner permissions to trigger a manual repository re-index.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
