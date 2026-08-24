"use client";

import { useEffect, useRef } from "react";
import { useChat } from "ai/react";
import {
  AlertCircle,
  BrainCircuit,
  SendHorizontal,
  Sparkles,
  Square,
  RefreshCw,
  Info,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { MessageBubble } from "@/components/chat/message-bubble";
import { cn } from "@/lib/utils";

const SUGGESTED_QUERIES = [
  "Where is the authentication logic implemented?",
  "Explain the database schema and relationships",
  "How do I run the testing suite?",
  "Summarize the project architecture and main modules",
];

export interface RepoChatViewProps {
  orgId: string;
  repoId: string;
  repoFullName: string;
  userRole?: string;
  ingestionStatus?: "pending" | "indexing" | "ready" | "error";
}

/**
 * Task 112: Project Brain conversational RAG chat UI.
 * Streams answers from POST /api/orgs/[orgId]/repos/[repoId]/chat using Vercel AI SDK.
 * Renders grounded answers with markdown, copyable code blocks, and context citation badges.
 */
export function RepoChatView({
  orgId,
  repoId,
  repoFullName,
  userRole,
  ingestionStatus = "ready",
}: RepoChatViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    isLoading,
    error,
    append,
    stop,
    reload,
  } = useChat({
    api: `/api/orgs/${orgId}/repos/${repoId}/chat`,
  });

  const isUnindexed = ingestionStatus === "pending" || ingestionStatus === "error";

  // Auto-scroll to the newest chunk unless the user scrolled up to inspect previous answers.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isLoading]);

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
  };

  const autoResize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  const handleSuggestionClick = (query: string) => {
    void append({ role: "user", content: query });
  };

  const trimmed = input.trim();
  const canSubmit = Boolean(trimmed) && !isLoading;

  const isOverloadedError = Boolean(error) && /429|rate limit|overload/i.test(error?.message ?? "");
  const isAccessDeniedError =
    Boolean(error) &&
    (/403|forbidden/i.test(error?.message ?? "") || /role/i.test(error?.message ?? ""));

  return (
    <div className="flex h-[calc(100vh-14rem)] min-h-130 flex-col rounded-xl border border-border/60 bg-background/95 shadow-sm backdrop-blur-xs">
      {/* Header bar */}
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-3 bg-muted/20 rounded-t-xl">
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/20">
            <BrainCircuit className="size-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm">Project Brain</span>
              <Badge variant="outline" className="font-mono text-[11px] py-0 px-1.5 font-normal">
                {repoFullName}
              </Badge>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {ingestionStatus && (
            <Badge
              variant={
                ingestionStatus === "ready"
                  ? "secondary"
                  : ingestionStatus === "indexing"
                    ? "default"
                    : "outline"
              }
              className="text-[10px] capitalize"
            >
              {ingestionStatus === "ready"
                ? "Indexed"
                : ingestionStatus === "indexing"
                  ? "Indexing..."
                  : "Unindexed"}
            </Badge>
          )}
          {userRole && (
            <Badge variant="secondary" className="text-[10px] capitalize">
              {userRole}
            </Badge>
          )}
        </div>
      </div>

      {/* Unindexed repository notice banner */}
      {isUnindexed && messages.length === 0 && (
        <div className="flex items-start gap-2.5 border-b border-amber-500/20 bg-amber-500/10 px-4 py-3 text-amber-600 dark:text-amber-400 text-xs">
          <Info className="mt-0.5 size-4 shrink-0" />
          <div className="flex-1">
            <p className="font-medium">Repository Not Yet Fully Indexed</p>
            <p className="opacity-90">
              This repository has not been indexed yet. Please run the indexing workflow to enable
              full Project Brain semantic code search.
            </p>
          </div>
        </div>
      )}

      {/* Message history scroll area */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6"
        aria-live="polite"
      >
        {isLoading && messages.length === 0 && !error ? (
          <div className="space-y-6 py-4" aria-busy="true" aria-label="Booting Project Brain">
            <div className="space-y-2">
              <Skeleton className="ml-auto h-4 w-20" />
              <Skeleton className="ml-auto h-12 w-2/3 rounded-xl" />
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="h-4 w-28" />
              </div>
              <Skeleton className="h-24 w-full rounded-xl" />
              <div className="flex gap-2">
                <Skeleton className="h-5 w-32 rounded-md" />
                <Skeleton className="h-5 w-24 rounded-md" />
              </div>
            </div>
          </div>
        ) : messages.length === 0 && !error ? (
          <div className="flex h-full min-h-70 flex-col items-center justify-center gap-4 text-center px-4">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary border border-primary/20 shadow-xs">
              <BrainCircuit className="size-7" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="font-semibold text-base text-foreground">
                Welcome to the Project Brain
              </h2>
              <p className="text-muted-foreground text-xs leading-relaxed">
                Ask anything about {repoFullName}. Answers are grounded in the indexed codebase —
                complete with sources and copyable code.
              </p>
            </div>

            <div className="mt-2 grid w-full max-w-lg grid-cols-1 gap-2 sm:grid-cols-2 text-left">
              {SUGGESTED_QUERIES.map((query) => (
                <button
                  key={query}
                  type="button"
                  disabled={isLoading}
                  onClick={() => handleSuggestionClick(query)}
                  className="group hover:border-primary/40 hover:bg-accent/60 flex items-center gap-2.5 rounded-lg border border-border/60 bg-card/60 p-3 text-xs transition-all hover:shadow-xs disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Sparkles className="text-primary size-3.5 shrink-0 group-hover:scale-110 transition-transform" />
                  <span className="truncate text-foreground/90 group-hover:text-foreground">
                    {query}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((message) => (
          <MessageBubble
            key={message.id}
            message={message}
            isLoading={isLoading && message === messages[messages.length - 1]}
          />
        ))}

        {error && (
          <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3.5 text-destructive text-sm">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div className="flex-1 space-y-1">
              <p className="font-medium text-xs">
                {isOverloadedError
                  ? "AI Service Overloaded"
                  : isAccessDeniedError
                    ? "Access Denied"
                    : "Request Error"}
              </p>
              <p className="text-xs opacity-90 leading-normal">
                {isOverloadedError
                  ? "The AI service is currently experiencing high load. Please try again in a moment."
                  : isAccessDeniedError
                    ? "You need permission to query this repository's Project Brain."
                    : error.message ||
                      "An unexpected error occurred while communicating with the AI service."}
              </p>
              <div className="pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => reload()}
                  className="h-7 text-xs border-destructive/30 hover:bg-destructive/10"
                >
                  <RefreshCw className="mr-1.5 size-3" />
                  Retry Question
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Input composer form */}
      <form
        onSubmit={(event) => {
          if (!canSubmit) {
            event.preventDefault();
            return;
          }
          handleSubmit(event);
          requestAnimationFrame(() => {
            const el = textareaRef.current;
            if (el) el.style.height = "auto";
            stickToBottomRef.current = true;
          });
        }}
        className="flex items-end gap-2 border-t border-border/60 p-3 bg-muted/10 rounded-b-xl"
      >
        <Textarea
          ref={textareaRef}
          value={input}
          onChange={(event) => {
            handleInputChange(event);
            autoResize();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (canSubmit) handleSubmit(event as unknown as React.FormEvent);
            }
          }}
          placeholder={`Ask anything about ${repoFullName}...`}
          rows={1}
          disabled={isLoading}
          className="max-h-40 min-h-9 resize-none bg-background text-sm rounded-lg"
        />

        {isLoading && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => stop()}
            aria-label="Stop generating"
            title="Stop generating"
            className="h-9 px-3 shrink-0 gap-1.5"
          >
            <Square className="size-3 fill-current" />
            <span className="text-xs">Stop</span>
          </Button>
        )}

        <Button
          type="submit"
          size="icon"
          disabled={!canSubmit}
          aria-label="Send message"
          className={cn("h-9 w-9 shrink-0", isLoading && "hidden")}
        >
          <SendHorizontal className="size-4" />
        </Button>
      </form>
    </div>
  );
}
