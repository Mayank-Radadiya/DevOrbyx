"use client";

import { useEffect, useRef } from "react";
import { useChat } from "ai/react";
import {
  AlertCircle,
  BrainCircuit,
  Lock,
  SendHorizontal,
  Sparkles,
  Square,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ChatMarkdown } from "@/components/repos/chat-markdown";
import { cn } from "@/lib/utils";

const SUGGESTED_QUERIES = [
  "Where is the authentication logic?",
  "Explain the database schema",
  "How do I run the testing suite?",
  "Summarize the project structure",
];

/**
 * Task 67 — Project Brain chat UI. Streams from
 * POST /api/orgs/[orgId]/repos/[repoId]/chat (Vercel AI SDK data stream),
 * renders grounded answers as markdown with highlighted, copyable code blocks.
 * Contributor+ enforced by the API route; viewers get a read-only banner.
 */
export function RepoChatView({
  orgId,
  repoId,
  repoFullName,
  userRole,
}: {
  orgId: string;
  repoId: string;
  repoFullName: string;
  userRole?: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { messages, input, handleInputChange, handleSubmit, isLoading, error, append, stop } =
    useChat({
      api: `/api/orgs/${orgId}/repos/${repoId}/chat`,
    });

  const isViewer = userRole === "viewer";

  // Auto-scroll to the newest chunk unless the user scrolled up to read history.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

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
  const canSubmit = Boolean(trimmed) && !isLoading && !isViewer;

  const isOverloadedError = Boolean(error) && /429|rate limit|overload/i.test(error?.message ?? "");
  const isAccessDeniedError =
    Boolean(error) &&
    (/403|forbidden/i.test(error?.message ?? "") || /role/i.test(error?.message ?? ""));

  return (
    <div className="flex h-[calc(100vh-16rem)] min-h-120 flex-col rounded-lg border border-border/60 bg-background shadow-xs">
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
        <div className="flex items-center gap-2">
          <BrainCircuit className="text-primary size-4" />
          <span className="font-medium text-sm">Project Brain</span>
          <span className="font-mono text-muted-foreground text-xs">{repoFullName}</span>
        </div>
        {userRole && (
          <Badge variant={isViewer ? "outline" : "secondary"} className="text-xs">
            {userRole}
          </Badge>
        )}
      </div>

      {isViewer && (
        <div className="flex items-center gap-2 border-warning/20 bg-warning/10 border-b px-4 py-2.5 text-warning text-xs">
          <Lock className="size-3.5 shrink-0" />
          <span>
            <strong>Read-only (Viewer role):</strong> Contributor or higher permissions are required
            to ask questions.
          </span>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 space-y-5 overflow-y-auto p-4"
        aria-live="polite"
      >
        {isLoading && messages.length === 0 && !error ? (
          <div className="space-y-5" aria-busy="true" aria-label="Booting Project Brain">
            <div className="space-y-1">
              <Skeleton className="ml-auto h-3 w-16" />
              <Skeleton className="ml-auto h-12 w-2/3 rounded-xl" />
            </div>
            <div className="space-y-1">
              <span className="flex items-center gap-1.5">
                <BrainCircuit className="text-primary size-3.5" />
                <Skeleton className="h-3 w-24" />
              </span>
              <Skeleton className="h-20 w-full rounded-xl" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        ) : (
          messages.length === 0 &&
          !error && (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <BrainCircuit className="text-primary size-10 opacity-50" />
              <p className="font-semibold text-foreground">Welcome to the Project Brain</p>
              <p className="text-muted-foreground max-w-sm text-sm">
                Ask anything about {repoFullName}. Answers are grounded in the indexed codebase —
                complete with sources and copyable code.
              </p>
              <div className="mt-2 grid w-full max-w-lg grid-cols-1 gap-2 sm:grid-cols-2">
                {SUGGESTED_QUERIES.map((query) => (
                  <button
                    key={query}
                    type="button"
                    disabled={isViewer || isLoading}
                    onClick={() => handleSuggestionClick(query)}
                    className="hover:border-primary/50 hover:bg-accent/50 flex items-center gap-2 rounded-md border border-border/60 bg-background px-3 py-2.5 text-left text-xs transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Sparkles className="text-primary size-3.5 shrink-0" />
                    <span className="truncate">{query}</span>
                  </button>
                ))}
              </div>
            </div>
          )
        )}

        {messages.map((message) => (
          <div key={message.id} className="space-y-1">
            <div
              className={cn(
                "font-medium text-muted-foreground text-xs uppercase tracking-wide",
                message.role === "user" ? "text-right" : ""
              )}
            >
              {message.role === "user" ? (
                <span className="flex items-center justify-end gap-1.5">
                  You <User className="size-3.5" />
                </span>
              ) : (
                <span className="flex items-center gap-1.5">
                  <BrainCircuit className="text-primary size-3.5" /> Project Brain
                </span>
              )}
            </div>
            <div
              className={cn(
                "rounded-md px-3.5 py-2.5 text-sm leading-relaxed",
                message.role === "user"
                  ? "bg-primary text-primary-foreground ml-auto w-fit max-w-[85%] whitespace-pre-wrap"
                  : "border-border/40 bg-muted/50 border max-w-full"
              )}
            >
              {message.role === "assistant" ? (
                message.content ? (
                  <ChatMarkdown content={message.content} />
                ) : (
                  isLoading && <Spinner className="size-4" />
                )
              ) : (
                message.content
              )}
            </div>
          </div>
        ))}

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/8 p-3 text-destructive text-sm">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">
                {isOverloadedError
                  ? "The AI is currently overloaded"
                  : isAccessDeniedError
                    ? "Access Denied"
                    : "Request Error"}
              </p>
              <p className="text-xs opacity-90">
                {isOverloadedError
                  ? "The AI is currently overloaded. Please try again in a moment."
                  : isAccessDeniedError
                    ? "You need Contributor or higher permissions in this organization to ask questions."
                    : "Something went wrong reaching the AI service. Please try again."}
              </p>
            </div>
          </div>
        )}
      </div>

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
        className="flex items-end gap-2 border-t border-border/60 p-3"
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
          placeholder={
            isViewer
              ? "Read-only access: Contributor or higher role required to chat..."
              : `Ask anything about ${repoFullName}...`
          }
          rows={1}
          disabled={isLoading || isViewer}
          className="max-h-40 min-h-9 resize-none"
        />
        {isLoading && (
          <Button
            type="button"
            variant="outline"
            onClick={() => stop()}
            aria-label="Stop generating"
            title="Stop generating"
          >
            <Square className="size-3.5 fill-current" />
            Stop
          </Button>
        )}
        <Button
          type="submit"
          size="icon"
          disabled={!canSubmit}
          aria-label="Send message"
          className={cn(isLoading && "hidden")}
        >
          <SendHorizontal className="size-4" />
        </Button>
      </form>
    </div>
  );
}
