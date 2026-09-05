"use client";

import { useEffect, useState } from "react";

export interface RunEvent {
  id: string;
  run_id: string | null;
  org_id: string | null;
  repo_id: string | null;
  timestamp: string;
  event_type: string;
  summary_text: string;
  actor_id: string | null;
  cost_delta: number;
}

interface UseRunEventsResult {
  events: RunEvent[];
  connected: boolean;
  totalCost: number;
  loading: boolean;
}

const MAX_RECONNECT_DELAY_MS = 30_000;

/** Statuses after which a run emits no further events — skip live streaming. */
export const TERMINAL_RUN_STATUSES = new Set([
  "completed",
  "cancelled",
  "auto_rejected",
  "rejected",
  "test_failed",
  "human_takeover",
]);

export function useRunEvents(
  orgId: string,
  repoId: string,
  runId: string,
  initialStatus?: string,
  initialEvents: RunEvent[] = []
): UseRunEventsResult {
  const [events, setEvents] = useState<RunEvent[]>(initialEvents);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(initialEvents.length === 0);

  useEffect(() => {
    if (!orgId || !repoId || !runId) return;
    const base = `/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/events`;
    let es: EventSource | null = null;
    let disposed = false;
    let attempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function absorb(list: RunEvent[]) {
      setEvents((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        const fresh = list.filter((e) => e.id && !seen.has(e.id));
        return fresh.length
          ? [...prev, ...fresh].sort((a, b) => a.timestamp.localeCompare(b.timestamp))
          : prev;
      });
    }

    async function backfill() {
      try {
        const res = await fetch(base);
        if (res.ok) {
          const data = (await res.json()) as { events: RunEvent[] };
          absorb(data.events || []);
        }
      } catch {
        /* backfill is best-effort */
      }
    }

    async function openStream() {
      if (initialStatus && TERMINAL_RUN_STATUSES.has(initialStatus)) return;
      try {
        const res = await fetch(`${base}/token`, { method: "POST" });
        if (!res.ok) throw new Error(`token mint failed: ${res.status}`);
        const { token } = (await res.json()) as { token: string };
        if (disposed) return;
        const relayBase = process.env.NEXT_PUBLIC_SSE_URL || "http://localhost:4001";
        es = new EventSource(
          `${relayBase.replace(/\/$/, "")}/events?runId=${encodeURIComponent(runId)}&token=${encodeURIComponent(token)}`
        );
        es.onopen = () => {
          attempt = 0;
          setConnected(true);
        };
        es.onmessage = (ev) => {
          try {
            absorb([JSON.parse(ev.data) as RunEvent]);
          } catch {
            /* ignore malformed frame */
          }
        };
        es.onerror = () => {
          setConnected(false);
          es?.close();
          es = null;
          if (disposed) return;
          // Replay anything emitted while we were disconnected; absorb() dedups.
          backfill();
          const delay = Math.min(1000 * 2 ** attempt++, MAX_RECONNECT_DELAY_MS);
          reconnectTimer = setTimeout(openStream, delay);
        };
      } catch {
        if (disposed) return;
        setConnected(false);
        const delay = Math.min(1000 * 2 ** attempt++, MAX_RECONNECT_DELAY_MS);
        reconnectTimer = setTimeout(openStream, delay);
      }
    }

    backfill()
      .catch(() => {
        /* best-effort */
      })
      .finally(() => setLoading(false));
    openStream();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      es?.close();
      setConnected(false);
    };
  }, [orgId, repoId, runId]);

  const totalCost = events.reduce((sum, e) => sum + (e.cost_delta || 0), 0);
  return { events, connected, totalCost, loading };
}
