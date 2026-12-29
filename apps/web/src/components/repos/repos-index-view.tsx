"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Ellipsis, GitBranch, Plus, Search } from "lucide-react";
import type { Repo } from "@/db";
import { PageHeader } from "@/components/redesign/page-header";
import { SegmentedControl } from "@/components/redesign/segmented-control";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RepoConnectStatusBadge } from "./repo-connect-status-badge";
import { fetchConnectedRepos } from "./repo-connect-repositories";

type RepoRow = Pick<Repo, "id" | "fullName" | "ingestionStatus"> & { updatedAt?: string | Date };
type Inventory = { kind: "loading" } | { kind: "error" } | { kind: "loaded"; repos: RepoRow[] };

const frame = "mx-auto grid w-full min-w-0 max-w-6xl gap-6 px-4 py-6 md:px-6 xl:px-8 xl:py-8";
const panel = "min-w-0 rounded-xl border border-hairline bg-panel";
const linkClass =
  "rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const scopes = [
  { value: "all", label: "All" },
  { value: "ready", label: "Ready" },
  { value: "ingesting", label: "Ingesting" },
  { value: "attention", label: "Needs attention" },
] as const;

type Scope = (typeof scopes)[number]["value"];

const scopeStatuses: Record<Exclude<Scope, "all">, readonly string[]> = {
  ready: ["ready", "completed"],
  ingesting: ["pending", "in_progress", "indexing"],
  attention: ["failed", "error", "partial_success"],
};

const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function updatedTime(repo: RepoRow) {
  return repo.updatedAt ? new Date(repo.updatedAt).getTime() : 0;
}

function matchesScope(repo: RepoRow, scope: Scope) {
  return scope === "all" || scopeStatuses[scope].includes(repo.ingestionStatus);
}

function IndexLoadingRows() {
  return (
    <div className={panel} role="status">
      <span className="sr-only">Loading repositories</span>
      <div aria-hidden="true" className="divide-y divide-hairline">
        {Array.from({ length: 5 }, (_, index) => (
          <div className="flex h-16 items-center justify-between gap-4 px-4" key={index}>
            <span className="h-4 w-36 max-w-1/2 rounded-sm bg-surface" />
            <span className="h-4 w-16 rounded-full bg-surface" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Keeps the inventory title and row footprint in place while the route resolves. */
export function ReposIndexLoading() {
  return (
    <div className={frame}>
      <PageHeader title="Repositories" />
      <IndexLoadingRows />
    </div>
  );
}

/** Lists active repositories with local search, ingestion scopes and direct actions. */
export function ReposIndexView({
  orgId,
  orgSlug,
  orgName,
  canManage,
}: {
  orgId: string;
  orgSlug: string;
  orgName: string;
  canManage: boolean;
}) {
  const [inventory, setInventory] = useState<Inventory>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [scope, setScope] = useState<Scope>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("updated");
  const workspace = `/dashboard/${orgSlug}`;
  const base = `${workspace}/repos`;

  useEffect(() => {
    const controller = new AbortController();
    void fetchConnectedRepos(orgId, controller.signal)
      .then((repos) => {
        if (!controller.signal.aborted) {
          setInventory(repos ? { kind: "loaded", repos } : { kind: "error" });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setInventory({ kind: "error" });
      });
    return () => controller.abort();
  }, [orgId, attempt]);

  const repos = inventory.kind === "loaded" ? inventory.repos : [];
  const search = query.trim().toLowerCase();
  const visible = repos
    .filter((repo) => matchesScope(repo, scope) && repo.fullName.toLowerCase().includes(search))
    .sort((a, b) =>
      sort === "name" ? a.fullName.localeCompare(b.fullName) : updatedTime(b) - updatedTime(a)
    );

  return (
    <div className={frame}>
      <PageHeader
        title="Repositories"
        className="grid-cols-1"
        breadcrumb={
          <ol className="-my-1 -ms-1 flex min-w-0 max-w-full items-center gap-2 overflow-hidden p-1 text-caption text-text-muted">
            <li className="min-w-0">
              <Link href={workspace} className={`${linkClass} block min-w-0 truncate`} title={orgName}>
                {orgName}
              </Link>
            </li>
            <li aria-hidden="true" className="shrink-0">
              /
            </li>
            <li aria-current="page" className="shrink-0">
              Repos
            </li>
          </ol>
        }
        action={
          canManage && (
            <Button className="min-h-(--target)" render={<Link href={`${base}/connect`} />}>
              <Plus aria-hidden="true" /> Connect repository
            </Button>
          )
        }
      />

      {inventory.kind === "loading" && <IndexLoadingRows />}
      {inventory.kind === "error" && (
        <Alert variant="destructive" role="alert">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <p>Repositories could not be loaded.</p>
            <Button
              variant="outline"
              className="min-h-(--target)"
              onClick={() => {
                setInventory({ kind: "loading" });
                setAttempt((previous) => previous + 1);
              }}
            >
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {inventory.kind === "loaded" &&
        (repos.length === 0 ? (
          <div className={panel}>
            <EmptyState
              title="No active repositories"
              description={
                canManage
                  ? "Connect a repository to start indexing and reviewing changes."
                  : "A workspace maintainer can connect a repository."
              }
            />
          </div>
        ) : (
          <section className={panel} aria-label="Active repositories">
            <div className="flex min-w-0 flex-wrap items-center gap-3 border-b border-hairline p-3">
              <SegmentedControl<Scope>
                label="Filter by ingestion status"
                options={scopes.map(({ value, label }) => ({
                  value,
                  label: `${label} (${repos.filter((repo) => matchesScope(repo, value)).length})`,
                }))}
                value={scope}
                onValueChange={setScope}
                className="w-full sm:w-auto sm:min-w-96"
              />
              <label className="relative min-w-0 basis-full sm:ms-auto sm:max-w-64 sm:flex-1">
                <span className="sr-only">Search repositories</span>
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-muted"
                />
                <Input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search repositories…"
                  className="min-h-(--target) items-center [&>input]:ps-9"
                />
              </label>
              <label className="shrink-0 text-caption">
                <span className="sr-only">Sort repositories</span>
                <select
                  value={sort}
                  onChange={(event) => setSort(event.target.value)}
                  className="min-h-(--target) max-w-full rounded-lg border border-border-control bg-bg px-2 text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <option value="updated">Recently updated</option>
                  <option value="name">Name A–Z</option>
                </select>
              </label>
            </div>
            {visible.length ? (
              <ul className="divide-y divide-hairline">
                {visible.map((repo) => (
                  <RepositoryRow key={repo.id} repo={repo} href={`${base}/${repo.id}`} />
                ))}
              </ul>
            ) : (
              <EmptyState
                title="No matching repositories"
                action={
                  <Button
                    variant="outline"
                    onClick={() => {
                      setScope("all");
                      setQuery("");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            )}
            <p
              role="status"
              className="border-t border-hairline px-4 py-2 text-meta text-text-muted tabular-nums"
            >
              Showing {visible.length} of {repos.length} active repositories
            </p>
          </section>
        ))}
    </div>
  );
}

function RepositoryRow({ repo, href }: { repo: RepoRow; href: string }) {
  const updated = repo.updatedAt ? new Date(repo.updatedAt) : null;
  return (
    <li className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,.7fr)_minmax(0,1fr)_auto]">
      <Link
        href={href}
        className={`${linkClass} flex min-w-0 items-start gap-2 py-1 text-ui font-medium`}
      >
        <GitBranch aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-text-muted" />
        <span className="min-w-0 wrap-anywhere">{repo.fullName}</span>
      </Link>
      <span className="col-start-1 row-start-2 ps-6 sm:col-start-auto sm:row-start-auto sm:ps-0">
        <RepoConnectStatusBadge status={repo.ingestionStatus} />
      </span>
      <span className="col-start-1 row-start-3 ps-6 text-meta text-text-muted tabular-nums sm:col-start-auto sm:row-start-auto sm:ps-0">
        {updated && Number.isFinite(updated.getTime()) && (
          <>
            Updated <time dateTime={updated.toISOString()}>{shortDate.format(updated)} UTC</time>
          </>
        )}
      </span>
      <Popover>
        <PopoverTrigger
          aria-label={`Actions for ${repo.fullName}`}
          className={buttonVariants({
            variant: "ghost",
            size: "icon",
            className:
              "col-start-2 row-span-3 row-start-1 min-h-(--target) min-w-(--target) sm:col-start-auto sm:row-span-1 sm:row-start-auto",
          })}
        >
          <Ellipsis aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent className="grid w-36 gap-0.5 p-1 text-ui" aria-label="Repository actions">
          {[
            { label: "Open", href },
            { label: "Runs", href: `${href}/runs` },
            { label: "Settings", href: `${href}/settings` },
          ].map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="flex min-h-(--target) items-center rounded-md px-2 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring"
            >
              {item.label}
            </Link>
          ))}
        </PopoverContent>
      </Popover>
    </li>
  );
}
