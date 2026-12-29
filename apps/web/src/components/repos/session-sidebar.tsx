"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ellipsis, MessageSquare, Trash2 } from "lucide-react";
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
}

/**
 * Lists the caller's chat sessions in a compact stack or desktop sidebar.
 */
export function SessionSidebar({ orgId, slug, repoId }: SessionSidebarProps) {
  const pathname = usePathname();
  const [sessions, setSessions] = useState<ChatSession[] | null>(null);
  const [error, setError] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/chat/sessions`);
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { sessions: ChatSession[] };
      setSessions(data.sessions);
    } catch {
      setError(true);
    }
  }, [orgId, repoId]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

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
      className="flex min-w-0 flex-col border-b border-border bg-surface md:w-48 md:shrink-0 md:border-e md:border-b-0 lg:w-56 xl:w-64"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border p-3">
        <h2 className="text-sm font-semibold text-foreground">Chats</h2>
        <NewChatButton slug={slug} orgId={orgId} repoId={repoId} />
      </div>

      <ScrollArea className="h-28 md:h-[max(24rem,calc(100dvh-14rem))]" scrollbarGutter>
        <div className="flex flex-col gap-1 p-2">
          {sessions === null && !error && (
            <div
              className="flex flex-col gap-2 p-1"
              data-testid="sessions-loading"
              aria-busy="true"
              aria-label="Loading chat history"
            >
              {[0, 1, 2].map((i) => (
                <div key={i} aria-hidden="true" className="space-y-1.5 rounded-md px-2 py-2">
                  <Skeleton className="h-3.5 w-4/5 bg-background motion-reduce:animate-none" />
                  <Skeleton className="h-3 w-2/5 bg-background motion-reduce:animate-none" />
                </div>
              ))}
            </div>
          )}

          {error && (
            <Alert variant="destructive" className="space-y-1 px-3 py-2">
              <p>Couldn&apos;t load chats.</p>
              <Button type="button" size="xs" variant="outline" onClick={() => void loadSessions()}>
                Retry
              </Button>
            </Alert>
          )}

          {sessions !== null && sessions.length === 0 && !error && (
            <EmptyState title="No chats yet." heading="h3" className="px-2 py-4" />
          )}

          {sessions?.map((session) => {
            const isActive = pathname?.endsWith(`/${session.id}`) ?? false;
            return (
              <div
                key={session.id}
                className={cn(
                  "flex items-center gap-1 rounded-[var(--radius-control)] border-s-2",
                  isActive
                    ? "border-primary bg-background"
                    : "border-transparent hover:bg-background"
                )}
              >
                <Link
                  href={`/dashboard/${slug}/repos/${repoId}/chat/${session.id}`}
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
                        size="icon-sm"
                        aria-label={`Options for ${session.title}`}
                        disabled={deletingId === session.id}
                        className="mr-1 text-muted-foreground hover:text-foreground"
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

      <p className="flex items-start gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
        <MessageSquare aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        Chats are private to you and this repository
      </p>
    </aside>
  );
}
