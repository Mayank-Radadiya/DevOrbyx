"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ellipsis, MessageSquare, Trash2 } from "lucide-react";
import type { ChatSession } from "@/db";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { NewChatButton } from "@/components/repos/new-chat-button";

/**
 * Relative time like "yesterday" / "5 days ago" via Intl.RelativeTimeFormat.
 */
export function formatRelativeTime(date: Date | string): string {
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const then = typeof date === "string" ? new Date(date) : date;
  const diffMs = then.getTime() - Date.now();
  const diffSeconds = Math.round(diffMs / 1000);
  const diffMinutes = Math.round(diffMs / 60_000);
  const diffHours = Math.round(diffMs / 3_600_000);

  if (Math.abs(diffSeconds) < 60) return rtf.format(diffSeconds, "second");
  if (Math.abs(diffMinutes) < 60) return rtf.format(diffMinutes, "minute");
  if (Math.abs(diffHours) < 24) return rtf.format(diffHours, "hour");

  const startOfThen = new Date(then.getFullYear(), then.getMonth(), then.getDate());
  const startOfNow = new Date();
  startOfNow.setHours(0, 0, 0, 0);
  const calendarDays = Math.round((startOfThen.getTime() - startOfNow.getTime()) / 86_400_000);

  if (Math.abs(calendarDays) < 7) return rtf.format(calendarDays, "day");
  if (Math.abs(calendarDays) < 30) return rtf.format(Math.round(calendarDays / 7), "week");
  return rtf.format(Math.round(calendarDays / 30), "month");
}

export interface SessionSidebarProps {
  orgId: string;
  repoId: string;
}

/**
 * Lists the caller's chat sessions for this repo. Hidden below md by the
 * layout wrapper — mobile users navigate sessions from the welcome page.
 */
export function SessionSidebar({ orgId, repoId }: SessionSidebarProps) {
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
    <aside className="hidden w-64 shrink-0 flex-col border-r border-border/60 bg-muted/20 md:flex">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-3">
        <h2 className="text-sm font-semibold text-foreground">Chats</h2>
        <NewChatButton orgId={orgId} repoId={repoId} />
      </div>

      <ScrollArea className="flex-1">
        <div className="flex flex-col gap-0.5 p-2">
          {sessions === null && !error && (
            <div
              className="flex flex-col gap-2 p-1"
              data-testid="sessions-loading"
              aria-busy="true"
              aria-label="Loading chat history"
            >
              {[0, 1, 2].map((i) => (
                <div key={i} className="animate-pulse space-y-1.5 rounded-lg p-2">
                  <div className="bg-muted h-3.5 w-4/5 rounded" />
                  <div className="bg-muted h-2.5 w-2/5 rounded" />
                </div>
              ))}
            </div>
          )}

          {error && (
            <p className="text-muted-foreground px-2 py-2 text-xs">
              Couldn&apos;t load chats.{" "}
              <button
                type="button"
                onClick={() => void loadSessions()}
                className="text-foreground underline underline-offset-2"
              >
                Retry
              </button>
            </p>
          )}

          {sessions !== null && sessions.length === 0 && !error && (
            <p className="text-muted-foreground px-2 py-2 text-xs">No chats yet.</p>
          )}

          {sessions?.map((session) => {
            const isActive = pathname?.endsWith(`/${session.id}`) ?? false;
            return (
              <div
                key={session.id}
                className={cn(
                  "group relative flex items-center rounded-lg transition-colors",
                  isActive ? "bg-accent text-accent-foreground" : "hover:bg-accent/60"
                )}
              >
                <Link
                  href={`./${session.id}`}
                  aria-current={isActive ? "page" : undefined}
                  className="flex min-w-0 flex-1 flex-col gap-0.5 px-2.5 py-2"
                >
                  <span className="truncate text-xs font-medium">{session.title}</span>
                  <span className="text-muted-foreground truncate text-[10px]">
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
                        className="mr-1 h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                      >
                        <Ellipsis className="size-3.5" />
                      </Button>
                    }
                  />
                  <PopoverContent align="end" className="w-40 p-1">
                    <PopoverClose
                      render={
                        <button
                          type="button"
                          onClick={() => void deleteSession(session.id)}
                          disabled={deletingId === session.id}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors",
                            "text-destructive hover:bg-destructive/10",
                            deletingId === session.id && "pointer-events-none opacity-50"
                          )}
                        >
                          <Trash2 className="size-3.5" />
                          {deletingId === session.id ? "Deleting…" : "Delete"}
                        </button>
                      }
                    />
                  </PopoverContent>
                </Popover>
              </div>
            );
          })}
        </div>
      </ScrollArea>

      <div className="border-t border-border/60 p-2">
        <MessageSquare className="text-muted-foreground mb-1 ml-1 inline size-3" />
        <span className="text-muted-foreground ml-1 text-[10px]">
          Chats are private to you and this repository
        </span>
      </div>
    </aside>
  );
}
