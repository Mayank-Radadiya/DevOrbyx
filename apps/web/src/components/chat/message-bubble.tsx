"use client";

import { memo, useState } from "react";
import type { Message } from "ai";
import { BrainCircuit, FileCode2, User, ChevronDown, ChevronUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
    <div className={cn("flex w-full gap-3 py-3", isUser ? "justify-end" : "justify-start")}>
      {!isUser && (
        <Avatar className="mt-0.5 size-8 shrink-0 border border-primary/20 bg-primary/10 text-primary">
          <AvatarFallback className="bg-primary/10 text-primary">
            <BrainCircuit className="size-4" />
          </AvatarFallback>
        </Avatar>
      )}

      <div
        className={cn("flex max-w-[85%] flex-col space-y-2", isUser ? "items-end" : "items-start")}
      >
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <span className="font-medium">{isUser ? "You" : "Project Brain"}</span>
        </div>

        <div
          className={cn(
            "rounded-xl px-4 py-3 text-sm leading-relaxed",
            isUser
              ? "bg-primary text-primary-foreground font-normal whitespace-pre-wrap shadow-xs"
              : "border border-border/50 bg-card text-card-foreground shadow-xs"
          )}
        >
          {isUser ? (
            message.content
          ) : message.content ? (
            <ChatMarkdown content={message.content} />
          ) : (
            isLoading && (
              <div className="flex items-center gap-2 text-muted-foreground text-xs py-1">
                <Spinner className="size-4 text-primary" />
                <span>Searching codebase & formulating answer...</span>
              </div>
            )
          )}
        </div>

        {/* Context Citations (Context Badges) */}
        {!isUser && citations.length > 0 && (
          <div className="mt-1 flex flex-col space-y-1.5 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                <FileCode2 className="size-3 text-primary" />
                Context:
              </span>
              {citations.map((citation) => {
                const matchedSource = sources.find(
                  (s) => s.citationLabel === citation || s.filePath === citation
                );
                return (
                  <Badge
                    key={citation}
                    variant="secondary"
                    onClick={() => {
                      onCitationClick?.(citation, matchedSource);
                      setShowSources((prev) => !prev);
                    }}
                    className="cursor-pointer font-mono text-[11px] hover:bg-secondary/80 hover:text-foreground transition-colors flex items-center gap-1 py-0.5 px-2 border border-border/60"
                  >
                    <span>{citation}</span>
                    {matchedSource?.similarity != null && (
                      <span className="opacity-70 text-[10px]">
                        {`(${Math.round(matchedSource.similarity * 100)}%)`}
                      </span>
                    )}
                  </Badge>
                );
              })}
              {sources.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSources((prev) => !prev)}
                  className="text-muted-foreground hover:text-foreground text-[10px] flex items-center gap-0.5 ml-1 transition-colors"
                  aria-label="Toggle source snippets"
                >
                  {showSources ? (
                    <ChevronUp className="size-3" />
                  ) : (
                    <ChevronDown className="size-3" />
                  )}
                  <span>{showSources ? "Hide snippets" : "View snippets"}</span>
                </button>
              )}
            </div>

            {/* Expandable Snippet Preview */}
            {showSources && sources.length > 0 && (
              <div className="mt-2 space-y-2 rounded-lg border border-border/60 bg-muted/40 p-2.5 text-xs">
                {sources.map((source, idx) => (
                  <div
                    key={`${source.filePath}-${idx}`}
                    className="border-b border-border/40 pb-2 last:border-b-0 last:pb-0"
                  >
                    <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground mb-1">
                      <span className="font-semibold text-foreground">
                        {source.citationLabel || source.filePath}
                      </span>
                      {source.chunkType && (
                        <span className="uppercase text-[9px] px-1.5 py-0.5 rounded bg-muted">
                          {source.chunkType}
                        </span>
                      )}
                    </div>
                    {source.snippet && (
                      <pre className="overflow-x-auto rounded bg-background/80 p-2 font-mono text-[11px] text-muted-foreground leading-snug">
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
        <Avatar className="mt-0.5 size-8 shrink-0 border border-border/60 bg-muted text-muted-foreground">
          <AvatarFallback className="bg-muted text-foreground">
            <User className="size-4" />
          </AvatarFallback>
        </Avatar>
      )}
    </div>
  );
});
