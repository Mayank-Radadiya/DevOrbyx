"use client";

import { useRef, useState } from "react";
import { useChat, type Message } from "ai/react";
import {
  AlertCircle,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  Lock,
  SendHorizontal,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export interface CitationSource {
  filePath: string;
  startLine?: number | null;
  endLine?: number | null;
  chunkType?: string;
  similarity?: number | null;
  citationLabel: string;
  snippet?: string;
}

/**
 * Task 61 — "Ask Project Brain" chat UI. Streams responses from
 * POST /api/orgs/[orgId]/repos/[repoId]/chat (Vercel AI SDK data stream)
 * and surfaces RAG citation file paths with line numbers and expandable context sources.
 * Contributor+ only (enforced by the API route; page gates membership).
 */
export function RepoAskView({
  orgId,
  repoId,
  repoFullName,
  userRole,
  initialMessages,
}: {
  orgId: string;
  repoId: string;
  repoFullName: string;
  userRole?: string;
  initialMessages?: Message[];
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  const isViewer = userRole === "viewer";

  const { messages, input, handleInputChange, handleSubmit, isLoading, error, data } = useChat({
    initialMessages,
    api: `/api/orgs/${orgId}/repos/${repoId}/chat`,
  });

  const { citations, sources } = extractLatestCitationData(data);
  const hasSources = (sources && sources.length > 0) || (citations && citations.length > 0);

  const handleCopyCitation = (text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedFile(text);
    setTimeout(() => setCopiedFile(null), 2000);
  };

  const isAccessDeniedError =
    Boolean(error) &&
    (error?.message?.includes("403") ||
      error?.message?.toLowerCase().includes("forbidden") ||
      error?.message?.toLowerCase().includes("role") ||
      isViewer);

  return (
    <div className="flex h-[max(26rem,calc(100dvh-16rem))] min-w-0 flex-col rounded-[var(--radius-panel)] border border-hairline bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
        <div className="min-w-0">
          <span className="font-medium text-ui">One-off question</span>
          <p className="wrap-anywhere font-mono text-caption text-text-muted">{repoFullName}</p>
        </div>
        {userRole && (
          <Badge variant={isViewer ? "outline" : "secondary"} className="text-xs">
            {userRole}
          </Badge>
        )}
      </div>

      {isViewer && (
        <div className="flex items-center gap-2 border-b border-hairline bg-tint-warning px-4 py-2.5 text-warning text-xs">
          <Lock className="size-3.5 shrink-0" />
          <span>
            <strong>Viewer access</strong> · Contributors, maintainers, and owners can submit
            questions.
          </span>
        </div>
      )}

      <div
        role="log"
        aria-label="Questions and answers"
        className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto p-4"
      >
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted-foreground text-sm">
            <p className="font-medium">Ask anything about this codebase.</p>
            <p className="max-w-sm text-xs">
              Ask where a function is defined or how a part of the repository works.
            </p>
          </div>
        )}

        {messages.map((message) => (
          <div key={message.id} className="space-y-1">
            <div className="flex items-center gap-1.5 font-medium text-muted-foreground text-caption">
              {message.role === "user" ? (
                <>
                  <User className="size-3.5" /> You
                </>
              ) : (
                <>
                  <BrainCircuit className="size-3.5 text-primary" /> Project Brain
                </>
              )}
            </div>
            <div
              className={cn(
                "max-w-[85%] rounded-md px-3.5 py-2.5 whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed",
                message.role === "user"
                  ? "ml-auto border border-hairline bg-surface text-text"
                  : "bg-panel text-text"
              )}
            >
              {message.content || (isLoading ? <Spinner className="size-4" /> : null)}
            </div>
          </div>
        ))}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-hairline bg-tint-danger p-3 text-danger text-ui"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">
                {isAccessDeniedError ? "Access Denied" : "Request Error"}
              </p>
              <p className="text-xs opacity-90">
                {isAccessDeniedError
                  ? "You need Contributor or higher permissions in this organization to ask questions."
                  : "Something went wrong reaching the AI service. Please try again."}
              </p>
            </div>
          </div>
        )}
      </div>

      {hasSources && !isLoading && (
        <div className="border-t border-hairline bg-surface">
          <button
            type="button"
            onClick={() => setSourcesOpen(!sourcesOpen)}
            aria-expanded={sourcesOpen}
            className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2 text-left hover:bg-surface-hover focus-visible:inset-ring-2 focus-visible:inset-ring-ring"
          >
            <div className="flex items-center gap-2">
              {sourcesOpen ? (
                <ChevronDown className="size-3.5 text-muted-foreground" />
              ) : (
                <ChevronRight className="size-3.5 text-muted-foreground" />
              )}
              <span className="font-medium text-muted-foreground text-caption">
                Context sources for last answer
              </span>
              <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0">
                {sources.length || citations.length} chunk
                {(sources.length || citations.length) === 1 ? "" : "s"}
              </Badge>
            </div>
            <span className="text-[11px] text-muted-foreground">
              {sourcesOpen ? "Hide sources" : "Show sources"}
            </span>
          </button>

          {sourcesOpen && (
            <div className="max-h-60 space-y-2 overflow-y-auto border-t border-border/40 px-4 py-3">
              {sources.length > 0
                ? sources.map((src, idx) => (
                    <div
                      key={`${src.filePath}-${src.startLine}-${idx}`}
                      className="rounded-md border border-hairline bg-background/80 p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1">
                        <a
                          href={citationUrl(repoFullName, src.filePath, src.startLine, src.endLine)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Open ${src.citationLabel} on GitHub`}
                          className="flex items-center gap-1.5 font-mono text-foreground hover:text-primary hover:underline transition-colors text-left"
                        >
                          <FileCode2 className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="font-semibold">{src.filePath}</span>
                          {src.startLine && (
                            <Badge variant="secondary" className="font-mono text-[10px] px-1 py-0">
                              L{src.startLine}
                              {src.endLine && src.endLine !== src.startLine
                                ? `-L${src.endLine}`
                                : ""}
                            </Badge>
                          )}
                        </a>
                        <div className="flex items-center gap-2">
                          {typeof src.similarity === "number" && (
                            <span className="text-[10px] text-muted-foreground">
                              {Math.round(src.similarity * 100)}% match
                            </span>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-5 text-muted-foreground hover:text-foreground"
                            onClick={() => handleCopyCitation(src.citationLabel)}
                            aria-label="Copy citation"
                          >
                            {copiedFile === src.citationLabel ? (
                              <Check className="size-3 text-success" />
                            ) : (
                              <Copy className="size-3" />
                            )}
                          </Button>
                        </div>
                      </div>

                      {src.snippet && (
                        <pre className="mt-1.5 max-h-24 overflow-x-auto rounded bg-muted/40 p-2 font-mono text-[11px] text-muted-foreground leading-relaxed whitespace-pre-wrap">
                          {src.snippet}
                        </pre>
                      )}
                    </div>
                  ))
                : citations.map((file) => (
                    <span
                      key={file}
                      className="inline-flex max-w-full items-center gap-1.5 rounded border border-input bg-background px-2 py-1 font-mono text-xs mr-1.5 mb-1.5"
                    >
                      <a
                        href={citationUrl(repoFullName, file)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open ${file} on GitHub`}
                        className="inline-flex items-center gap-1.5 truncate hover:text-primary hover:underline transition-colors"
                      >
                        <FileCode2 className="size-3 shrink-0 text-muted-foreground" />
                        <span className="truncate">{file}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyCitation(file)}
                        aria-label="Copy citation path"
                      >
                        {copiedFile === file ? (
                          <Check className="size-3 text-success shrink-0" />
                        ) : (
                          <Copy className="size-3 text-muted-foreground shrink-0" />
                        )}
                      </button>
                    </span>
                  ))}
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          if (isViewer) {
            e.preventDefault();
            return;
          }
          handleSubmit(e);
          requestAnimationFrame(() => {
            if (textareaRef.current) textareaRef.current.style.height = "auto";
          });
        }}
        className="flex items-end gap-2 border-t border-hairline p-3"
      >
        <Textarea
          ref={textareaRef}
          value={input}
          onChange={handleInputChange}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (!isLoading && !isViewer && input.trim()) {
                handleSubmit(e as unknown as React.FormEvent);
              }
            }
          }}
          placeholder={
            isViewer
              ? "Read-only access: Contributor or higher role required to chat..."
              : `Ask anything about ${repoFullName}...`
          }
          rows={1}
          disabled={isLoading || isViewer}
          className="min-w-0 flex-1 [&>textarea]:min-h-11 [&>textarea]:max-h-32 [&>textarea]:resize-none"
        />
        <Button
          type="submit"
          size="icon"
          disabled={isLoading || isViewer || !input.trim()}
          aria-label="Send message"
        >
          {isLoading ? <Spinner className="size-4" /> : <SendHorizontal className="size-4" />}
        </Button>
      </form>
    </div>
  );
}

function citationUrl(
  repoFullName: string,
  filePath: string,
  startLine?: number | null,
  endLine?: number | null
): string {
  const anchor =
    startLine != null && startLine > 0
      ? `#L${startLine}${endLine && endLine !== startLine ? `-L${endLine}` : ""}`
      : "";
  return `https://github.com/${repoFullName}/blob/HEAD/${filePath}${anchor}`;
}

function extractLatestCitationData(data: unknown[] | undefined): {
  citations: string[];
  sources: CitationSource[];
} {
  if (!data || data.length === 0) return { citations: [], sources: [] };
  for (let i = data.length - 1; i >= 0; i--) {
    const entry = data[i] as { citations?: unknown; sources?: unknown };
    if (entry && (Array.isArray(entry.citations) || Array.isArray(entry.sources))) {
      const citations = Array.isArray(entry.citations)
        ? entry.citations.filter((c): c is string => typeof c === "string")
        : [];
      const sources = Array.isArray(entry.sources)
        ? (entry.sources as CitationSource[]).filter(Boolean)
        : [];
      if (citations.length > 0 || sources.length > 0) {
        return { citations, sources };
      }
    }
  }
  return { citations: [], sources: [] };
}
