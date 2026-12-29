"use client";

import { useState, useCallback } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type EventStatus = "enforced" | "blocked" | "quarantined" | "allowed";

interface PolicyEvent {
  id: number;
  status: EventStatus;
  label: string;
  detail: string;
  agent: string;
  ts: string;
}

const EVENT_POOL: Omit<PolicyEvent, "id" | "ts">[] = [
  { status: "enforced", label: "cap enforced", detail: "$45.20 / $100 limit", agent: "claude-3.7" },
  { status: "blocked", label: "zone blocked", detail: "/infra/prod/terraform", agent: "gpt-4o" },
  {
    status: "quarantined",
    label: "diff quarantined",
    detail: "892 lines across 14 files",
    agent: "gemini-2.5",
  },
  { status: "allowed", label: "write allowed", detail: "/src/components/**", agent: "claude-3.7" },
  {
    status: "blocked",
    label: "secret access denied",
    detail: "AWS_SECRET_ACCESS_KEY",
    agent: "gpt-4o",
  },
  {
    status: "enforced",
    label: "rate limited",
    detail: "12 req/min → paused 30s",
    agent: "gemini-2.5",
  },
  {
    status: "quarantined",
    label: "blast radius exceeded",
    detail: "38% of repo modified",
    agent: "gpt-4o",
  },
  {
    status: "allowed",
    label: "pr opened",
    detail: "feat/auth-refactor (82 lines)",
    agent: "claude-3.7",
  },
];

const STATUS_CONFIG: Record<EventStatus, { color: string; symbol: string }> = {
  enforced: { color: "text-warning", symbol: "⚡" },
  blocked: { color: "text-danger", symbol: "⊘" },
  quarantined: { color: "text-warning", symbol: "◈" },
  allowed: { color: "text-success", symbol: "✓" },
};

const FILTER_TABS: { label: string; value: EventStatus | "all" }[] = [
  { label: "All", value: "all" },
  { label: "Enforced", value: "enforced" },
  { label: "Blocked", value: "blocked" },
  { label: "Allowed", value: "allowed" },
];

function getTimestamp(): string {
  const now = new Date();
  return `${now.getHours().toString().padStart(2, "0")}:${now.getMinutes().toString().padStart(2, "0")}:${now.getSeconds().toString().padStart(2, "0")}`;
}

let _id = 0;
function makeEvent(): PolicyEvent {
  const pool = EVENT_POOL[Math.floor(Math.random() * EVENT_POOL.length)];
  return { ...pool, id: ++_id, ts: getTimestamp() };
}

const INITIAL_EVENTS: PolicyEvent[] = [
  { ...EVENT_POOL[0], id: ++_id, ts: "09:41:02" },
  { ...EVENT_POOL[1], id: ++_id, ts: "09:41:05" },
  { ...EVENT_POOL[2], id: ++_id, ts: "09:41:09" },
  { ...EVENT_POOL[3], id: ++_id, ts: "09:41:12" },
];

interface PolicyTerminalProps {
  className?: string;
  /** External filter override — when set, hides the internal tab bar */
  filter?: EventStatus | "all";
  /** Hide the tab bar (useful when embedded in a compact context) */
  compact?: boolean;
}

/** Lets visitors simulate a policy event and filter the sample feed. */
export function PolicyTerminal({
  className,
  filter: externalFilter,
  compact,
}: PolicyTerminalProps) {
  const [events, setEvents] = useState<PolicyEvent[]>(INITIAL_EVENTS);
  const [internalFilter, setInternalFilter] = useState<EventStatus | "all">("all");

  const activeFilter = externalFilter ?? internalFilter;
  const showTabs = !compact && externalFilter === undefined;

  const triggerEvent = useCallback(() => {
    setEvents((prev) => {
      const next = [makeEvent(), ...prev];
      return next.slice(0, 8);
    });
  }, []);

  const filteredEvents =
    activeFilter === "all" ? events : events.filter((e) => e.status === activeFilter);

  const displayEvents = filteredEvents.slice(0, 6);

  return (
    <Card className={cn("min-w-0", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
        <p className="text-ui font-medium text-text">Policy events</p>
        <Button variant="outline" onClick={triggerEvent} className="min-h-(--target) text-caption">
          Simulate
        </Button>
      </div>

      {showTabs && (
        <div
          role="group"
          aria-label="Filter policy events"
          className="flex flex-wrap gap-1 border-b border-hairline px-4 py-3"
        >
          {FILTER_TABS.map((tab) => (
            <Button
              key={tab.value}
              aria-pressed={activeFilter === tab.value}
              variant={activeFilter === tab.value ? "default" : "ghost"}
              onClick={() => setInternalFilter(tab.value)}
              className="min-h-(--target) px-2 text-caption forced-colors:aria-pressed:border-[Highlight] forced-colors:aria-pressed:underline"
            >
              {tab.label}
            </Button>
          ))}
        </div>
      )}

      <div className="min-h-52">
        <table
          aria-label="Policy events"
          className="w-full table-fixed border-collapse text-left text-caption"
        >
          <thead>
            <tr className="border-b border-hairline text-text-muted">
              <th scope="col" className="w-[37%] py-2 pr-2 pl-4 font-medium">
                Status
              </th>
              <th scope="col" className="py-2 pr-2 font-medium">
                Detail
              </th>
              <th scope="col" className="w-[27%] py-2 pr-4 text-right font-medium">
                Agent
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {displayEvents.map((event) => {
              const config = STATUS_CONFIG[event.status];
              return (
                <tr key={event.id}>
                  <td
                    className={cn(
                      "py-2 pr-2 pl-4 align-top font-medium wrap-anywhere",
                      config.color
                    )}
                  >
                    <span aria-hidden>{config.symbol} </span>
                    {event.label}
                  </td>
                  <td className="py-2 pr-2 align-top font-mono wrap-anywhere text-text-muted">
                    {event.detail}
                  </td>
                  <td className="py-2 pr-4 text-right align-top font-mono wrap-anywhere text-text-muted">
                    {event.agent}
                  </td>
                </tr>
              );
            })}
            {displayEvents.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-12 text-center text-text-muted">
                  No events match filter
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p
        aria-live="polite"
        aria-atomic="true"
        className="border-t border-hairline px-4 py-2 font-mono text-caption text-text-muted"
      >
        {events[0]?.ts ?? "—"} · {events.length} events intercepted
      </p>
    </Card>
  );
}
