"use client";

import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { EASE_OUT } from "@/lib/ease";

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
  {
    status: "enforced",
    label: "cap enforced",
    detail: "$45.20 / $100 limit",
    agent: "claude-3.7",
  },
  {
    status: "blocked",
    label: "zone blocked",
    detail: "/infra/prod/terraform",
    agent: "gpt-4o",
  },
  {
    status: "quarantined",
    label: "diff quarantined",
    detail: "892 lines across 14 files",
    agent: "gemini-2.5",
  },
  {
    status: "allowed",
    label: "write allowed",
    detail: "/src/components/**",
    agent: "claude-3.7",
  },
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

const STATUS_CONFIG: Record<
  EventStatus,
  { color: string; dot: string; symbol: string }
> = {
  enforced: {
    color: "text-amber-400",
    dot: "bg-amber-400",
    symbol: "⚡",
  },
  blocked: {
    color: "text-red-400",
    dot: "bg-red-400",
    symbol: "⊘",
  },
  quarantined: {
    color: "text-orange-400",
    dot: "bg-orange-400",
    symbol: "◈",
  },
  allowed: {
    color: "text-emerald-400",
    dot: "bg-emerald-400",
    symbol: "✓",
  },
};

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
];

export function PolicyTerminal({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const [events, setEvents] = useState<PolicyEvent[]>(INITIAL_EVENTS);

  useEffect(() => {
    if (reduce) return;
    const interval = setInterval(() => {
      setEvents((prev) => {
        const next = [makeEvent(), ...prev];
        return next.slice(0, 6); // keep 6 visible at most
      });
    }, 2200);
    return () => clearInterval(interval);
  }, [reduce]);

  return (
    <div
      className={cn(
        "policy-terminal relative overflow-hidden rounded-xl border border-white/[0.08] bg-[oklch(0.12_0_0)] shadow-2xl",
        className
      )}
    >
      {/* Terminal header bar */}
      <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-red-500/70" />
        <span className="size-2.5 rounded-full bg-amber-500/70" />
        <span className="size-2.5 rounded-full bg-emerald-500/70" />
        <span className="ml-3 font-mono text-[10px] text-white/30 tracking-widest uppercase">
          devorbyx · policy engine
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span className="font-mono text-[10px] text-emerald-400/70">live</span>
        </span>
      </div>

      {/* Column headers */}
      <div className="grid grid-cols-[auto_1fr_auto] gap-x-4 border-b border-white/[0.04] px-4 py-1.5">
        <span className="font-mono text-[9px] tracking-widest text-white/20 uppercase">status</span>
        <span className="font-mono text-[9px] tracking-widest text-white/20 uppercase">detail</span>
        <span className="font-mono text-[9px] tracking-widest text-white/20 uppercase">agent</span>
      </div>

      {/* Event feed */}
      <div className="flex flex-col divide-y divide-white/[0.035] px-1">
        <AnimatePresence initial={false} mode="popLayout">
          {events.map((event) => {
            const config = STATUS_CONFIG[event.status];
            return (
              <motion.div
                key={event.id}
                layout
                initial={{ opacity: 0, y: -8, filter: "blur(4px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.38, ease: EASE_OUT }}
                className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 px-3 py-2.5"
              >
                {/* Status */}
                <div className="flex items-center gap-1.5 min-w-[130px]">
                  <span className={cn("font-mono text-[11px]", config.color)}>
                    {config.symbol}
                  </span>
                  <span className={cn("font-mono text-[11px] font-medium", config.color)}>
                    {event.label}
                  </span>
                </div>

                {/* Detail */}
                <span className="truncate font-mono text-[11px] text-white/40">
                  {event.detail}
                </span>

                {/* Agent */}
                <span className="font-mono text-[10px] text-white/20 text-right">
                  {event.agent}
                </span>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* Bottom timestamp row */}
      <div className="border-t border-white/[0.04] px-4 py-2 flex items-center gap-2">
        <span className="font-mono text-[9px] text-white/15">
          {events[0]?.ts ?? "—"}
        </span>
        <span className="font-mono text-[9px] text-white/10">·</span>
        <span className="font-mono text-[9px] text-white/15">
          {events.length} events intercepted
        </span>
        <div className="ml-auto h-px flex-1 max-w-[60px] bg-gradient-to-r from-transparent to-emerald-500/30" />
      </div>

      {/* Glassmorphic inner glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-xl"
        style={{
          background:
            "radial-gradient(ellipse 80% 50% at 50% 0%, oklch(0.6315 0.1974 263.2789 / 0.06), transparent 60%)",
        }}
      />
    </div>
  );
}
