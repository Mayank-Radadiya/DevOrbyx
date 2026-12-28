"use client";

import { useEffect, useId, useRef } from "react";
import { useChat } from "ai/react";
import { AlertCircle, BrainCircuit, SendHorizontal, Square, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { MessageBubble } from "@/components/chat/message-bubble";
import { cn } from "@/lib/utils";
import type { Message } from "ai/react";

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
  sessionId: string;
  initialMessages: Message[];
}

/**
 * Task 112: Project Brain conversational RAG chat UI.
 * Streams answers from POST /api/orgs/[orgId]/repos/[repoId]/chat using Vercel AI SDK.
 * Every exchange is scoped to a persisted chat session via the request body.
 */
export function RepoChatView({
  orgId,
  repoId,
  repoFullName,
  userRole,
  sessionId,
  initialMessages,
}: RepoChatViewProps) {
  const composerId = useId();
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
    initialMessages,
    body: { sessionId },
  });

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
    <div className="flex h-[max(30rem,calc(100dvh-10rem))] min-w-0 flex-col rounded-[var(--radius-panel)] border border-border bg-background">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-surface text-muted-foreground">
            <BrainCircuit aria-hidden="true" className="size-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight">Project Brain</h1>
            <p className="wrap-anywhere text-sm text-muted-foreground">{repoFullName}</p>
          </div>
        </div>
        {userRole && (
          <Badge variant="secondary" className="capitalize">
            {userRole}
          </Badge>
        )}
      </header>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        role="region"
        aria-label="Conversation"
        tabIndex={0}
        className="@container min-h-0 flex-1 overflow-y-auto px-4 py-4 outline-hidden focus-visible:inset-ring-2 focus-visible:inset-ring-ring sm:px-6"
      >
        <div className="mx-auto flex min-h-full w-full max-w-3xl min-w-0 flex-col">
          {isLoading && messages.length === 0 && !error ? (
            <div role="group" aria-busy="true" aria-label="Booting Project Brain">
              <div className="space-y-6" aria-hidden="true">
                <div className="space-y-2">
                  <Skeleton className="ml-auto h-4 w-12 motion-reduce:animate-none" />
                  <Skeleton className="ml-auto h-12 w-2/3 rounded-[var(--radius-panel)] motion-reduce:animate-none" />
                </div>
                <div className="space-y-2">
                  <Skeleton className="h-4 w-28 motion-reduce:animate-none" />
                  <Skeleton className="h-24 w-5/6 rounded-[var(--radius-panel)] motion-reduce:animate-none" />
                </div>
              </div>
            </div>
          ) : messages.length === 0 && !error ? (
            <EmptyState
              className="my-auto"
              title="Welcome to the Project Brain"
              description={`Ask about ${repoFullName}. Answers draw on indexed code and include sources when available.`}
              action={
                <div className="grid w-full max-w-lg gap-2 @sm:grid-cols-2">
                  {SUGGESTED_QUERIES.map((query) => (
                    <Button
                      key={query}
                      type="button"
                      variant="outline"
                      disabled={isLoading}
                      onClick={() => handleSuggestionClick(query)}
                      className="h-full min-h-10 justify-start px-3 py-2 text-left text-sm wrap-anywhere whitespace-normal"
                    >
                      {query}
                    </Button>
                  ))}
                </div>
              }
            />
          ) : null}

          <div
            role="log"
            aria-label="Chat messages"
            aria-live="polite"
            aria-relevant="additions text"
            className="space-y-4"
          >
            {messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                isLoading={isLoading && message === messages[messages.length - 1]}
              />
            ))}
          </div>

          {error && (
            <Alert variant="destructive" className="mt-4 wrap-anywhere">
              <AlertCircle aria-hidden="true" className="size-4" />
              <div className="space-y-2">
                <p className="font-semibold">
                  {isOverloadedError
                    ? "AI Service Overloaded"
                    : isAccessDeniedError
                      ? "Access Denied"
                      : "Request Error"}
                </p>
                <AlertDescription>
                  {isOverloadedError
                    ? "The AI service is currently experiencing high load. Please try again in a moment."
                    : isAccessDeniedError
                      ? "You need permission to query this repository's Project Brain."
                      : error.message ||
                        "An unexpected error occurred while communicating with the AI service."}
                </AlertDescription>
                <Button type="button" variant="outline" size="sm" onClick={() => reload()}>
                  <RefreshCw aria-hidden="true" className="size-3" />
                  Retry Question
                </Button>
              </div>
            </Alert>
          )}
        </div>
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
        className="rounded-b-[var(--radius-panel)] border-t border-border bg-surface px-4 py-3 sm:px-6"
      >
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <label htmlFor={composerId} className="sr-only">
            Message Project Brain
          </label>
          <Textarea
            id={composerId}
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
            className="min-w-0 flex-1 rounded-[var(--radius-control)] [&>textarea]:min-h-11 [&>textarea]:max-h-40 [&>textarea]:resize-none [&>textarea]:py-2.5"
          />

          {isLoading && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => stop()}
              aria-label="Stop generating"
              title="Stop generating"
              className="h-11 gap-1.5 px-3"
            >
              <Square aria-hidden="true" className="size-3 fill-current" />
              <span className="text-xs">Stop</span>
            </Button>
          )}

          <Button
            type="submit"
            size="icon"
            disabled={!canSubmit}
            aria-label="Send message"
            className={cn("size-11 sm:size-11", isLoading && "hidden")}
          >
            <SendHorizontal aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}
