"use client";

import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { RunEvent } from "@/lib/hooks/use-run-events";

const EVENT_COLORS: Record<string, string> = {
  LLM_CALL: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  agent_step: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
  agent_loop_completed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  plan_generated: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
  gate_a_rejected: "bg-red-500/15 text-red-700 dark:text-red-400",
  gate_b_rejected: "bg-red-500/15 text-red-700 dark:text-red-400",
  sandbox_provisioned: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-400",
  sandbox_teardown: "bg-slate-500/15 text-slate-700 dark:text-slate-400",
  tests_run: "bg-teal-500/15 text-teal-700 dark:text-teal-400",
  pr_created: "bg-green-500/15 text-green-700 dark:text-green-400",
  pr_skipped: "bg-slate-500/15 text-slate-700 dark:text-slate-400",
};

function eventColor(type: string): string {
  return EVENT_COLORS[type] || "bg-muted text-muted-foreground";
}

const eventTime = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "UTC",
});

function formatTimestamp(ts: string): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "";
  return `${eventTime.format(date)} UTC`;
}

interface RunEventFeedProps {
  events: RunEvent[];
  connected: boolean;
  loading?: boolean;
  className?: string;
}

/** Renders live run events and follows new entries while pinned. */
export function RunEventFeed({ events, connected, loading = false, className }: RunEventFeedProps) {
  const feedRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const smoothScrollTop = useRef<number | null>(null);
  const eventCount = events.length;
  const previousEventCount = useRef(eventCount);

  useEffect(() => {
    const feed = feedRef.current;
    if (feed) feed.scrollTop = feed.scrollHeight;
  }, []);

  useEffect(() => {
    const hasNewEvents = eventCount > previousEventCount.current;
    previousEventCount.current = eventCount;
    const feed = feedRef.current;
    if (!feed || !hasNewEvents || !nearBottom.current) return;

    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    smoothScrollTop.current = prefersReduced ? null : feed.scrollTop;
    feed.scrollTo({ top: feed.scrollHeight, behavior: prefersReduced ? "auto" : "smooth" });
  }, [eventCount]);

  const totalCost = events.reduce((sum, e) => sum + (e.cost_delta || 0), 0);

  return (
    <div className={cn("flex min-h-0 flex-col rounded-md border", className)}>
      <div className="flex items-center justify-between border-b px-3 py-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            data-testid="live-activity-indicator"
            className={cn(
              "inline-block size-2 rounded-full",
              connected ? "animate-pulse bg-emerald-500" : "bg-muted-foreground"
            )}
          />
          <span className="text-sm font-medium">Live activity</span>
        </div>
        <Badge variant="outline" className="font-mono">
          ${totalCost.toFixed(6)}
        </Badge>
      </div>
      <div
        ref={feedRef}
        onScroll={({ currentTarget: feed }) => {
          const { scrollTop, scrollHeight, clientHeight } = feed;
          const atBottom = scrollHeight - scrollTop - clientHeight < 40;
          // Keep following during forward animation frames. Scrolling back stops it.
          if (
            !atBottom &&
            smoothScrollTop.current !== null &&
            scrollTop > smoothScrollTop.current
          ) {
            smoothScrollTop.current = scrollTop;
            return;
          }
          smoothScrollTop.current = null;
          nearBottom.current = atBottom;
        }}
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3"
      >
        {loading && events.length === 0 ? (
          <div className="space-y-2 py-4" aria-busy="true" aria-label="Loading activity">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-2">
                <div className="h-3 w-14 shrink-0 animate-pulse rounded bg-muted" />
                <div className="h-5 w-20 shrink-0 animate-pulse rounded bg-muted" />
                <div className="h-3 flex-1 animate-pulse rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : events.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No events yet.</p>
        ) : (
          events.map((e) => (
            <div key={e.id} className="flex items-start gap-2 text-sm">
              <time
                dateTime={e.timestamp}
                className="shrink-0 pt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground"
              >
                {formatTimestamp(e.timestamp)}
              </time>
              <Badge
                variant="outline"
                className={cn("shrink-0 font-mono text-[11px]", eventColor(e.event_type))}
              >
                {e.event_type}
              </Badge>
              <span className="min-w-0 flex-1 break-words text-muted-foreground">
                {e.summary_text}
              </span>
              {(e.cost_delta || 0) > 0 && (
                <span
                  className="shrink-0 pt-0.5 font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400"
                  title="Event cost"
                >
                  +${e.cost_delta.toFixed(6)}
                </span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
