"use client";

import { memo, useState } from "react";
import type { Message } from "ai";
import { BrainCircuit, FileCode2, User, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Spinner } from "@/components/ui/spinner";
import { ChatMarkdown } from "@/components/repos/chat-markdown";
import { cn } from "@/lib/utils";

export interface CitationSource {
  filePath: string;
  startLine?: number | null;
  endLine?: number | null;
  chunkType?: string;
  similarity?: number | null;
  citationLabel?: string;
  snippet?: string | null;
}

export interface MessageBubbleProps {
  message: Message;
  isLoading?: boolean;
  onCitationClick?: (citation: string, source?: CitationSource) => void;
}

/**
 * Extracts structured citations and sources from Vercel AI SDK annotations or custom properties.
 */
function extractCitationsAndSources(message: Message): {
  citations: string[];
  sources: CitationSource[];
} {
  const citations: string[] = [];
  const sources: CitationSource[] = [];

  // Check annotations array from Vercel AI SDK streamText data
  if (Array.isArray(message.annotations)) {
    for (const annotation of message.annotations) {
      if (annotation && typeof annotation === "object") {
        const ann = annotation as { citations?: string[]; sources?: CitationSource[] };
        if (Array.isArray(ann.citations)) {
          citations.push(...ann.citations);
        }
        if (Array.isArray(ann.sources)) {
          sources.push(...ann.sources);
        }
      }
    }
  }

  // Check custom message fields
  const customMsg = message as Message & {
    citations?: string[];
    sources?: CitationSource[];
  };
  if (Array.isArray(customMsg.citations)) {
    citations.push(...customMsg.citations);
  }
  if (Array.isArray(customMsg.sources)) {
    sources.push(...customMsg.sources);
  }

  const uniqueCitations = Array.from(new Set(citations));
  return { citations: uniqueCitations, sources };
}

/**
 * Task 112: MessageBubble component.
 * Renders user and assistant messages with markdown, avatars, and RAG context badges.
 */
export const MessageBubble = memo(function MessageBubble({
  message,
  isLoading,
  onCitationClick,
}: MessageBubbleProps) {
  const isUser = message.role === "user";
  const { citations, sources } = extractCitationsAndSources(message);
  const [showSources, setShowSources] = useState(false);

  return (
    <div className={cn("flex min-w-0 gap-2 sm:gap-3", isUser ? "justify-end" : "justify-start")}>
      {!isUser && (
        <Avatar aria-hidden="true" className="mt-0.5 size-8 shrink-0 border border-border">
          <AvatarFallback className="bg-surface text-muted-foreground">
            <BrainCircuit className="size-4" />
          </AvatarFallback>
        </Avatar>
      )}

      <div
        className={cn(
          "flex min-w-0 max-w-[calc(100%-2.5rem)] flex-col gap-2 sm:max-w-[85%]",
          isUser ? "items-end" : "items-start"
        )}
      >
        <div className="text-xs text-muted-foreground">
          <span className="font-medium">{isUser ? "You" : "Project Brain"}</span>
        </div>

        <div
          className={cn(
            "min-w-0 max-w-full rounded-[var(--radius-panel)] border px-3 py-2 text-sm leading-relaxed wrap-anywhere sm:px-4 sm:py-3",
            isUser
              ? "border-border bg-surface text-foreground whitespace-pre-wrap"
              : "border-border bg-background text-foreground"
          )}
        >
          {isUser ? (
            message.content
          ) : message.content ? (
            <ChatMarkdown content={message.content} />
          ) : (
            isLoading && (
              <div className="flex items-center gap-2 text-muted-foreground text-xs py-1">
                <Spinner
                  aria-hidden="true"
                  className="size-4 shrink-0 motion-reduce:animate-none"
                />
                <span>Searching codebase & formulating answer...</span>
              </div>
            )
          )}
        </div>

        {/* Context Citations (Context Badges) */}
        {!isUser && citations.length > 0 && (
          <div className="flex max-w-full min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <FileCode2 aria-hidden="true" className="size-3" />
                Context:
              </span>
              {citations.map((citation) => {
                const matchedSource = sources.find(
                  (s) => s.citationLabel === citation || s.filePath === citation
                );
                return (
                  <Button
                    key={citation}
                    type="button"
                    variant="outline"
                    size="xs"
                    aria-expanded={sources.length > 0 ? showSources : undefined}
                    onClick={() => {
                      onCitationClick?.(citation, matchedSource);
                      setShowSources((prev) => !prev);
                    }}
                    className="h-auto min-h-7 max-w-full gap-1 py-1 text-start font-mono text-xs wrap-anywhere whitespace-normal"
                  >
                    <span>{citation}</span>
                    {matchedSource?.similarity != null && (
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {`(${Math.round(matchedSource.similarity * 100)}%)`}
                      </span>
                    )}
                  </Button>
                );
              })}
              {sources.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setShowSources((prev) => !prev)}
                  className="text-muted-foreground"
                  aria-expanded={showSources}
                  aria-label="Toggle source snippets"
                >
                  {showSources ? (
                    <ChevronUp aria-hidden="true" className="size-3" />
                  ) : (
                    <ChevronDown aria-hidden="true" className="size-3" />
                  )}
                  <span>{showSources ? "Hide snippets" : "View snippets"}</span>
                </Button>
              )}
            </div>

            {/* Expandable Snippet Preview */}
            {showSources && sources.length > 0 && (
              <div className="min-w-0 space-y-2 rounded-[var(--radius-panel)] border border-border bg-surface p-3 text-xs">
                {sources.map((source, idx) => (
                  <div
                    key={`${source.filePath}-${idx}`}
                    className="border-b border-border pb-2 last:border-b-0 last:pb-0"
                  >
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground wrap-anywhere">
                      <span className="font-mono font-medium text-foreground">
                        {source.citationLabel || source.filePath}
                      </span>
                      {source.chunkType && (
                        <span className="rounded-md bg-background px-2 py-1">
                          {source.chunkType}
                        </span>
                      )}
                    </div>
                    {source.snippet && (
                      <pre
                        tabIndex={0}
                        aria-label="Source snippet"
                        className="overflow-x-auto rounded-md border border-border bg-background p-2 font-mono text-xs text-foreground outline-hidden focus-visible:inset-ring-2 focus-visible:inset-ring-ring"
                      >
                        {source.snippet}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {isUser && (
        <Avatar aria-hidden="true" className="mt-0.5 size-8 shrink-0 border border-border">
          <AvatarFallback className="bg-surface text-muted-foreground">
            <User className="size-4" />
          </AvatarFallback>
        </Avatar>
      )}
    </div>
  );
});
