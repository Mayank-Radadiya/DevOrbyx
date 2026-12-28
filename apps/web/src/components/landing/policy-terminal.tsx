"use client";

import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { useState, useCallback } from "react";
import { cn } from "@/lib/utils";
import { EASE_OUT, SPRING_LAYOUT } from "@/lib/ease";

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

const STATUS_CONFIG: Record<EventStatus, { color: string; dot: string; symbol: string }> = {
  enforced: { color: "text-amber-400", dot: "bg-amber-400", symbol: "⚡" },
  blocked: { color: "text-red-400", dot: "bg-red-400", symbol: "⊘" },
  quarantined: { color: "text-orange-400", dot: "bg-orange-400", symbol: "◈" },
  allowed: { color: "text-emerald-400", dot: "bg-emerald-400", symbol: "✓" },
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

export function PolicyTerminal({
  className,
  filter: externalFilter,
  compact,
}: PolicyTerminalProps) {
  const reduce = useReducedMotion();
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
    <div
      className={cn(
        "policy-terminal relative overflow-hidden rounded-xl border border-white/[0.08] bg-ink-raised shadow-2xl group",
        className
      )}
    >
      {/* Terminal header bar */}
      <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-red-500/70" />
        <span className="size-2.5 rounded-full bg-amber-500/70" />
        <span className="size-2.5 rounded-full bg-emerald-500/70" />
        <span className="ml-3 font-mono text-[10px] text-white/30 tracking-[0.15em] uppercase">
          devorbyx · policy engine
        </span>
        <button
          onClick={triggerEvent}
          className="ml-auto flex items-center gap-2 rounded bg-white/5 px-3 py-1.5 border border-white/10 transition-colors cursor-pointer hover:bg-white/10 hover:border-white/15 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-raised"
        >
          <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span className="font-mono text-[10px] text-white/80">Simulate</span>
        </button>
      </div>

      {/* Filter tabs */}
      {showTabs && (
        <div className="relative flex items-center gap-0 border-b border-white/[0.04] px-4">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.value}
              onClick={() => setInternalFilter(tab.value)}
              className={cn(
                "relative px-3 py-2 font-mono text-[10px] tracking-[0.15em] uppercase transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-200",
                activeFilter === tab.value ? "text-white/80" : "text-white/25 hover:text-white/50"
              )}
            >
              {tab.label}
              {activeFilter === tab.value && (
                <motion.span
                  layoutId="terminal-tab-indicator"
                  className="absolute inset-x-1 bottom-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent"
                  transition={reduce ? { duration: 0 } : SPRING_LAYOUT}
                />
              )}
            </button>
          ))}
        </div>
      )}

      {/* Column headers */}
      <div className="grid grid-cols-[auto_1fr_auto] gap-x-4 border-b border-white/[0.04] px-4 py-1.5 bg-[linear-gradient(to_right,rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:14px_24px]">
        <span className="font-mono text-[9px] tracking-[0.15em] text-white/20 uppercase">
          status
        </span>
        <span className="font-mono text-[9px] tracking-[0.15em] text-white/20 uppercase">
          detail
        </span>
        <span className="font-mono text-[9px] tracking-[0.15em] text-white/20 uppercase">
          agent
        </span>
      </div>

      {/* Event feed */}
      <div className="flex flex-col min-h-[250px] divide-y divide-white/[0.035] px-1 bg-[linear-gradient(to_right,rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:14px_24px]">
        <AnimatePresence initial={false} mode="popLayout">
          {displayEvents.map((event) => {
            const config = STATUS_CONFIG[event.status];
            return (
              <motion.div
                key={event.id}
                layout
                initial={reduce ? false : { opacity: 0, y: -8, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.38, ease: EASE_OUT }}
                className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 px-3 py-2.5"
              >
                <div className="flex items-center gap-1.5 min-w-[130px]">
                  <span className={cn("font-mono text-[11px]", config.color)}>{config.symbol}</span>
                  <span className={cn("font-mono text-[11px] font-medium", config.color)}>
                    {event.label}
                  </span>
                </div>
                <span className="truncate font-mono text-[11px] text-white/40">{event.detail}</span>
                <span className="font-mono text-[10px] text-white/20 text-right">
                  {event.agent}
                </span>
              </motion.div>
            );
          })}
        </AnimatePresence>
        {displayEvents.length === 0 && (
          <div className="flex items-center justify-center py-12">
            <span className="font-mono text-[11px] text-white/20">No events match filter</span>
          </div>
        )}
      </div>

      {/* Bottom timestamp row */}
      <div className="border-t border-white/[0.04] px-4 py-2 flex items-center gap-2">
        <span className="font-mono text-[9px] text-white/15">{events[0]?.ts ?? "—"}</span>
        <span className="font-mono text-[9px] text-white/10">·</span>
        <span className="font-mono text-[9px] text-white/15">
          {events.length} events intercepted
        </span>
        <div className="ml-auto h-px flex-1 max-w-[60px] bg-gradient-to-r from-transparent to-emerald-500/30" />
      </div>
    </div>
  );
}
