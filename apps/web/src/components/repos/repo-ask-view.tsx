"use client";

import { useRef } from "react";
import { useChat } from "ai/react";
import { BrainCircuit, FileCode2, SendHorizontal, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/**
 * Task 61 — "Ask Project Brain" chat UI. Streams responses from
 * POST /api/orgs/[orgId]/repos/[repoId]/chat (Vercel AI SDK data stream)
 * and surfaces RAG citation file paths returned via StreamData.
 * Contributor+ only (enforced by the API route; page gates membership).
 */
export function RepoAskView({
  orgId,
  repoId,
  repoFullName,
}: {
  orgId: string;
  repoId: string;
  repoFullName: string;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { messages, input, handleInputChange, handleSubmit, isLoading, error, data } = useChat({
    api: `/api/orgs/${orgId}/repos/${repoId}/chat`,
  });

  const latestCitations = extractLatestCitations(data);

  return (
    <div className="flex h-[calc(100vh-16rem)] min-h-[480px] flex-col rounded-lg border border-border/60 bg-background">
      <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
        <BrainCircuit className="size-4 text-primary" />
        <span className="font-medium text-sm">Project Brain</span>
        <span className="font-mono text-muted-foreground text-xs">{repoFullName}</span>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted-foreground text-sm">
            <BrainCircuit className="size-8 opacity-40" />
            <p>Ask anything about this codebase.</p>
            <p className="text-xs">Answers are grounded in the repository's indexed context.</p>
          </div>
        )}

        {messages.map((message) => (
          <div key={message.id} className="space-y-1">
            <div className="flex items-center gap-1.5 font-medium text-muted-foreground text-xs uppercase tracking-wide">
              {message.role === "user" ? (
                <>
                  <User className="size-3.5" /> You
                </>
              ) : (
                <>
                  <BrainCircuit className="size-3.5" /> Project Brain
                </>
              )}
            </div>
            <div
              className={cn(
                "max-w-[85%] rounded-md px-3 py-2 whitespace-pre-wrap text-sm",
                message.role === "user"
                  ? "ml-auto bg-primary text-primary-foreground"
                  : "bg-muted/50 text-foreground"
              )}
            >
              {message.content || (isLoading ? <Spinner className="size-4" /> : null)}
            </div>
          </div>
        ))}

        {error && (
          <p className="rounded-md border border-destructive/30 bg-destructive/8 p-2 text-destructive text-sm">
            Something went wrong reaching the AI service. Please try again.
          </p>
        )}
      </div>

      {(latestCitations?.length ?? 0) > 0 && !isLoading && (
        <div className="border-t border-border/60 px-4 py-2">
          <p className="mb-1 text-muted-foreground text-xs uppercase tracking-wide">
            Sources for last answer
          </p>
          <div className="flex flex-wrap gap-1">
            {latestCitations!.map((file) => (
              <span
                key={file}
                className="inline-flex max-w-full items-center gap-1 rounded-sm border border-input bg-background px-1.5 py-0.5 font-mono text-xs"
              >
                <FileCode2 className="size-3 shrink-0 text-muted-foreground" />
                <span className="truncate">{file}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          handleSubmit(e);
          requestAnimationFrame(() => {
            if (textareaRef.current) textareaRef.current.style.height = "auto";
          });
        }}
        className="flex items-end gap-2 border-t border-border/60 p-3"
      >
        <Textarea
          ref={textareaRef}
          value={input}
          onChange={handleInputChange}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (!isLoading && input.trim()) {
                handleSubmit(e as unknown as React.FormEvent);
              }
            }
          }}
          placeholder={`Ask about ${repoFullName}...`}
          rows={1}
          disabled={isLoading}
          className="max-h-32 min-h-9 resize-none"
        />
        <Button
          type="submit"
          size="icon"
          disabled={isLoading || !input.trim()}
          aria-label="Send message"
        >
          {isLoading ? <Spinner className="size-4" /> : <SendHorizontal className="size-4" />}
        </Button>
      </form>
    </div>
  );
}

function extractLatestCitations(data: unknown[] | undefined): string[] | undefined {
  if (!data || data.length === 0) return undefined;
  for (let i = data.length - 1; i >= 0; i--) {
    const entry = data[i] as { citations?: unknown };
    if (entry && Array.isArray(entry.citations)) {
      return entry.citations.filter((c): c is string => typeof c === "string");
    }
  }
  return undefined;
}
