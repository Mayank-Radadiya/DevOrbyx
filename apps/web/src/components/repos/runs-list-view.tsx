"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check } from "lucide-react";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { getRunStatusMeta } from "@/lib/runs/status-meta";
import { cn } from "@/lib/utils";

export interface RunListItem {
  id: string;
  status: string;
  createdAt: string | Date;
  issueTitle?: string | null;
  actorUsername?: string | null;
  totalCost?: string | null;
  prUrl?: string | null;
  prNumber?: number | null;
  durationMs?: number | null;
}

interface RunsListViewProps {
  initialRuns: RunListItem[];
  asOf: string;
  statuses: readonly string[];
  activeStatus: string | null;
  page: number;
  totalPages: number;
  total: number;
  basePath: string;
}

const scopes = ["awaiting_approval", "executing", "completed"];
const date = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });
const cost = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 4,
});
const linkStyle =
  "inline-flex min-h-(--target) items-center rounded-md px-3 text-caption font-medium hover:bg-surface-hover";

function formatDuration(ms: number | null | undefined): string | null {
  if (ms == null || ms < 0) return null;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function RunRow({ run, basePath, asOf }: { run: RunListItem; basePath: string; asOf: number }) {
  const created = new Date(run.createdAt);
  const minutes = Math.max(0, Math.floor((asOf - created.getTime()) / 60_000));
  const age =
    minutes < 60
      ? relative.format(-minutes, "minute")
      : minutes < 1440
        ? relative.format(-Math.floor(minutes / 60), "hour")
        : relative.format(-Math.floor(minutes / 1440), "day");
  const duration = formatDuration(run.durationMs);

  return (
    <li className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-3 hover:bg-surface-hover sm:px-4">
      <Link
        href={`${basePath}/${run.id}`}
        className="grid min-h-(--target) min-w-0 gap-x-4 gap-y-1 rounded-sm py-3 text-ui sm:grid-cols-[minmax(0,1fr)_minmax(8rem,auto)_minmax(6rem,auto)] sm:items-center"
      >
        <span className="grid min-w-0 gap-0.5">
          {run.issueTitle && <span className="font-medium wrap-anywhere">{run.issueTitle}</span>}
          <span className="flex flex-wrap gap-x-2 text-caption text-text-muted">
            <code translate="no" className="wrap-anywhere" title={run.id}>
              {run.id.slice(0, 8)}
            </code>
            {run.actorUsername && <span className="wrap-anywhere">@{run.actorUsername}</span>}
          </span>
        </span>
        <RunStatusBadge
          status={run.status}
          className="h-auto max-w-full justify-self-start whitespace-normal"
        />
        <span className="flex flex-wrap gap-x-2 gap-y-0.5 text-caption text-text-muted tabular-nums">
          {run.totalCost != null && <span>{cost.format(Number(run.totalCost))}</span>}
          <time dateTime={created.toISOString()} title={`${date.format(created)} UTC`}>
            {age}
          </time>
          {duration && <span title="Duration">{duration}</span>}
        </span>
      </Link>
      {run.prUrl && (
        <a
          href={run.prUrl}
          target="_blank"
          rel="noreferrer"
          data-testid="runs-pr-link"
          className="inline-flex min-h-(--target) items-center gap-1 rounded-sm text-caption text-primary hover:underline"
        >
          PR#{run.prNumber ?? "?"}
          <ArrowUpRight aria-hidden="true" className="size-3.5" />
        </a>
      )}
    </li>
  );
}

/** Keeps server status filters, pagination and the existing live refresh cadence. */
export function RunsListView({
  initialRuns,
  asOf,
  statuses,
  activeStatus,
  page,
  totalPages,
  total,
  basePath,
}: RunsListViewProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const matching = needle
    ? initialRuns.filter((run) =>
        [run.id, run.issueTitle, run.actorUsername, run.prNumber].some((value) =>
          String(value ?? "")
            .toLowerCase()
            .includes(needle)
        )
      )
    : initialRuns;
  const counts = new Map<string, number>();
  for (const { status } of initialRuns) counts.set(status, (counts.get(status) ?? 0) + 1);

  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(timer);
  }, [router]);

  function href(status: string | null, nextPage: number) {
    const query = new URLSearchParams();
    if (status) query.set("status", status);
    if (nextPage > 1) query.set("page", String(nextPage));
    return query.size > 0 ? `${basePath}?${query}` : basePath;
  }

  const visibleScopes = [null, ...scopes.filter((status) => statuses.includes(status))];
  if (activeStatus && !visibleScopes.includes(activeStatus)) visibleScopes.push(activeStatus);

  return (
    <div className="grid min-w-0 gap-3">
      <div className="min-w-0 rounded-xl border border-hairline bg-panel">
        <div className="grid gap-3 border-b border-hairline p-3">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <nav
              aria-label="Run status scopes"
              data-testid="runs-status-filter"
              className="flex flex-wrap gap-1 rounded-lg bg-segmented-track p-1"
            >
              {visibleScopes.map((status) => {
                const selected = status === activeStatus;
                const count =
                  status === null
                    ? activeStatus === null
                      ? initialRuns.length
                      : null
                    : !activeStatus || selected
                      ? (counts.get(status) ?? 0)
                      : null;
                return (
                  <Link
                    key={status ?? "all"}
                    href={href(status, 1)}
                    scroll={false}
                    aria-current={selected ? "page" : undefined}
                    className={cn(
                      linkStyle,
                      selected && "bg-surface-raised text-primary shadow-[var(--shadow-card)]"
                    )}
                  >
                    {selected && (
                      <Check
                        aria-hidden="true"
                        className="me-1.5 size-4 shrink-0 forced-colors:text-[LinkText]"
                      />
                    )}
                    {status ? getRunStatusMeta(status).label : "All"}
                    {count !== null && (
                      <span className="ms-1.5 text-text-muted tabular-nums">{count}</span>
                    )}
                  </Link>
                );
              })}
            </nav>
            <span className="text-caption text-text-muted">Counts on this page</span>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Input
              type="search"
              aria-label="Search runs on this page"
              name="run-search"
              autoComplete="off"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search this page…"
              className="min-h-(--target) w-full sm:max-w-xs"
            />
            <label className="flex min-w-0 flex-wrap items-center gap-2 text-caption text-text-muted">
              Status
              <select
                value={activeStatus ?? ""}
                onChange={(event) =>
                  router.push(href(event.target.value || null, 1), { scroll: false })
                }
                className="min-h-(--target) min-w-0 max-w-full rounded-md border border-border-control bg-panel px-2 text-text"
              >
                <option value="">All statuses</option>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {getRunStatusMeta(status).label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {matching.length ? (
          <ul aria-label="Runs" className="divide-y divide-hairline">
            {matching.map((run) => (
              <RunRow key={run.id} run={run} basePath={basePath} asOf={Date.parse(asOf)} />
            ))}
          </ul>
        ) : (
          <EmptyState
            title={
              needle
                ? "No matching runs on this page"
                : activeStatus
                  ? "No runs with this status"
                  : "No runs yet"
            }
            action={
              needle ? (
                <button type="button" className={linkStyle} onClick={() => setSearch("")}>
                  Clear search
                </button>
              ) : activeStatus ? (
                <Link className={linkStyle} href={basePath}>
                  All runs
                </Link>
              ) : undefined
            }
          />
        )}
      </div>
      {totalPages > 1 && (
        <nav
          aria-label="Runs pagination"
          className="flex flex-wrap items-center justify-between gap-2"
          data-testid="runs-pagination"
        >
          <span className="text-caption text-text-muted tabular-nums">
            Page {page} of {totalPages} · {total} runs
          </span>
          <span className="flex gap-2">
            {page > 1 && (
              <Link href={href(activeStatus, page - 1)} className={linkStyle}>
                Previous
              </Link>
            )}
            {page < totalPages && (
              <Link href={href(activeStatus, page + 1)} className={linkStyle}>
                Next
              </Link>
            )}
          </span>
        </nav>
      )}
    </div>
  );
}
