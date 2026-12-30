"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Ellipsis, Trash2 } from "lucide-react";
import type { ChatSession } from "@/db";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { NewChatButton } from "@/components/repos/new-chat-button";
import { formatRelativeTime } from "@/lib/utils/time";

export interface SessionSidebarProps {
  orgId: string;
  slug: string;
  repoId: string;
  /** Current conversation when the URL does not contain the chat route. */
  activeSessionId?: string;
}

/**
 * Lists the caller's chat sessions in a compact stack or desktop sidebar.
 */
export function SessionSidebar({ orgId, slug, repoId, activeSessionId }: SessionSidebarProps) {
  const pathname = usePathname();
  const chatHref = `/dashboard/${slug}/repos/${repoId}/chat`;
  const historyId = useId();
  const [historyOpen, setHistoryOpen] = useState(false);
  const sessionRequest = useRef<AbortController | null>(null);
  const [sessions, setSessions] = useState<ChatSession[] | null>(null);
  const [error, setError] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    sessionRequest.current?.abort();
    const request = new AbortController();
    sessionRequest.current = request;
    setError(false);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/chat/sessions`, {
        signal: request.signal,
        cache: "no-store",
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { sessions: ChatSession[] };
      if (!request.signal.aborted) setSessions(data.sessions);
    } catch {
      if (!request.signal.aborted) setError(true);
    }
  }, [orgId, repoId]);

  useEffect(() => {
    // The sidebar persists between sessions. Reload when navigation commits.
    void loadSessions();
    return () => sessionRequest.current?.abort();
  }, [loadSessions, pathname]);

  const deleteSession = async (sessionId: string) => {
    setDeletingId(sessionId);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/chat/sessions/${sessionId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(String(res.status));
      setSessions((prev) => prev?.filter((s) => s.id !== sessionId) ?? prev);
    } catch {
      setError(true);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <aside
      aria-label="Chat history"
      className="flex min-w-0 flex-col border-b border-hairline bg-panel md:w-48 md:shrink-0 md:border-e md:border-b-0 lg:w-56 xl:w-64"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline p-3">
        <h2 className="hidden text-ui font-medium md:block">Chats</h2>
        <Button
          type="button"
          variant="ghost"
          aria-expanded={historyOpen}
          aria-controls={historyId}
          onClick={() => setHistoryOpen((open) => !open)}
          className="min-h-[var(--target)] gap-1.5 md:hidden"
        >
          Chats
          <ChevronDown aria-hidden="true" className={cn("size-4", historyOpen && "rotate-180")} />
        </Button>
        <NewChatButton slug={slug} orgId={orgId} repoId={repoId} variant="outline" />
      </div>

      <ScrollArea
        className={cn(
          "md:h-[max(24rem,calc(100dvh-14rem))] md:max-h-none",
          historyOpen ? "h-48" : "max-h-16"
        )}
        scrollbarGutter
      >
        <div id={historyId} className={cn("flex flex-col gap-1 md:p-2", historyOpen && "p-2")}>
          {sessions === null && !error && (
            <div
              className={cn("flex flex-col gap-2 p-1", !historyOpen && "hidden md:flex")}
              data-testid="sessions-loading"
              role="status"
              aria-busy="true"
              aria-label="Loading chat history"
            >
              {[0, 1, 2].map((i) => (
                <div key={i} aria-hidden="true" className="space-y-1.5 rounded-md px-2 py-2">
                  <Skeleton className="h-3.5 w-4/5 bg-surface motion-reduce:animate-none" />
                  <Skeleton className="h-3 w-2/5 bg-surface motion-reduce:animate-none" />
                </div>
              ))}
            </div>
          )}

          {error && (
            <Alert
              variant="destructive"
              className={cn("space-y-1 px-3 py-2", !historyOpen && "hidden md:grid")}
            >
              <p>Couldn&apos;t load chats.</p>
              <Button type="button" size="xs" variant="outline" onClick={() => void loadSessions()}>
                Retry
              </Button>
            </Alert>
          )}

          {sessions !== null && sessions.length === 0 && !error && (
            <EmptyState
              title="No chats yet."
              heading="h3"
              className={cn("px-2 py-4", !historyOpen && "hidden md:flex")}
            />
          )}

          {sessions?.map((session) => {
            const href = `${chatHref}/${session.id}`;
            const isActive =
              activeSessionId === undefined ? pathname === href : activeSessionId === session.id;
            return (
              <div
                key={session.id}
                className={cn(
                  "flex items-center gap-1 rounded-[var(--radius-control)] border-s-2",
                  isActive
                    ? "border-primary bg-tint-accent"
                    : "border-transparent hover:bg-surface-hover",
                  !historyOpen && !isActive && "hidden md:flex"
                )}
              >
                <Link
                  href={href}
                  aria-current={isActive ? "page" : undefined}
                  className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md px-2 py-2 outline-hidden focus-visible:inset-ring-2 focus-visible:inset-ring-ring"
                >
                  <span className="truncate text-sm font-medium text-foreground">
                    {session.title}
                  </span>
                  <span className="truncate text-xs text-muted-foreground tabular-nums">
                    {formatRelativeTime(session.updatedAt)}
                  </span>
                </Link>
                <Popover>
                  <PopoverTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Options for ${session.title}`}
                        disabled={deletingId === session.id}
                        className={cn(
                          "mr-1 size-[var(--target)] text-text-muted hover:text-text",
                          !historyOpen && "hidden md:inline-flex"
                        )}
                      >
                        <Ellipsis aria-hidden="true" className="size-3.5" />
                      </Button>
                    }
                  />
                  <PopoverContent
                    align="end"
                    className="w-40 rounded-[var(--radius-panel)] p-1 motion-reduce:transition-none"
                  >
                    <PopoverClose
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void deleteSession(session.id)}
                          disabled={deletingId === session.id}
                          className="w-full justify-start text-danger"
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                          {deletingId === session.id ? "Deleting…" : "Delete"}
                        </Button>
                      }
                    />
                  </PopoverContent>
                </Popover>
              </div>
            );
          })}
        </div>
      </ScrollArea>
    </aside>
  );
}
