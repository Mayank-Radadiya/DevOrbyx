"use client";

import { useEffect, useState } from "react";
import { ChatMarkdown } from "@/components/repos/chat-markdown";
import { Skeleton } from "@/components/ui/skeleton";

/** Fallback shown when the provenance API fails or returns no context. */
export const PROVENANCE_UNAVAILABLE = "Provenance data unavailable for this line";

export interface ProvenanceAuthor {
  name: string;
  email: string;
  username?: string | null;
  avatarUrl?: string | null;
}

export interface ProvenanceCommit {
  sha: string;
  message: string;
  committedDate: string;
  author: ProvenanceAuthor;
}

export interface ProvenanceRef {
  number: number;
  title: string;
  url: string;
  state: string;
}

export interface ProvenanceProjectBrain {
  available: boolean;
  summary: string | null;
  message?: string;
}

export interface ProvenanceResponse {
  file: string;
  line: number;
  commitSha: string;
  commit: ProvenanceCommit;
  author: ProvenanceAuthor;
  pullRequest: ProvenanceRef | null;
  issue: ProvenanceRef | null;
  prLink: string | null;
  issueLink: string | null;
  projectBrain: ProvenanceProjectBrain;
}

/**
 * Task 188 — On-demand fetch for the provenance API (Task 187 contract:
 * GET /api/repos/:repoId/provenance?file=path&line=N).
 */
export async function fetchProvenance(
  repoId: string,
  file: string,
  line: number
): Promise<ProvenanceResponse> {
  const res = await fetch(
    `/api/repos/${repoId}/provenance?file=${encodeURIComponent(file)}&line=${line}`
  );
  if (!res.ok) {
    throw new Error(`Provenance request failed with status ${res.status}`);
  }
  return (await res.json()) as ProvenanceResponse;
}

type LoadState =
  { status: "loading" } | { status: "error" } | { status: "done"; data: ProvenanceResponse };

/**
 * Popover body: fetches on mount (parent renders it only when open),
 * shows a skeleton while loading and a graceful fallback on failure.
 */
export function ProvenancePopoverContent({
  repoId,
  file,
  line,
}: {
  repoId: string;
  file: string;
  line: number;
}): React.ReactElement {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    fetchProvenance(repoId, file, line).then(
      (data) => {
        if (!cancelled) setState(data ? { status: "done", data } : { status: "error" });
      },
      () => {
        if (!cancelled) setState({ status: "error" });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [repoId, file, line]);

  if (state.status === "loading") {
    return (
      <div aria-busy="true" aria-live="polite" data-testid="provenance-loading">
        <p className="mb-2 text-xs text-muted-foreground">Loading provenance…</p>
        <Skeleton className="mb-1.5 h-4 w-3/4 motion-reduce:animate-none" />
        <Skeleton className="mb-1.5 h-4 w-1/2 motion-reduce:animate-none" />
        <Skeleton className="h-12 w-full motion-reduce:animate-none" />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <p role="status" data-testid="provenance-error" className="text-sm text-danger">
        {PROVENANCE_UNAVAILABLE}
      </p>
    );
  }

  return <ProvenanceDetails data={state.data} />;
}

/**
 * Pure render of a resolved provenance payload. The AI explanation is
 * rendered through ChatMarkdown (react-markdown escapes HTML, no
 * dangerouslySetInnerHTML) so Markdown/code snippets can't inject XSS.
 */
export function ProvenanceDetails({ data }: { data: ProvenanceResponse }): React.ReactElement {
  const shortSha = data.commit.sha.slice(0, 7);
  const explanation = data.projectBrain.summary;
  return (
    <div data-testid="provenance-details" className="min-w-0 space-y-3 text-sm wrap-anywhere">
      <div>
        <p className="font-semibold text-foreground">
          {data.author.name}
          {data.author.username ? (
            <span className="ml-1.5 font-normal text-muted-foreground">
              @{data.author.username}
            </span>
          ) : null}
        </p>
        <p className="text-xs text-muted-foreground tabular-nums">
          <span className="font-mono">{shortSha}</span> ·{" "}
          {new Date(data.commit.committedDate).toLocaleString()}
        </p>
      </div>
      {data.pullRequest || data.issue ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {data.pullRequest && data.prLink ? (
            <a
              href={data.prLink}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-sm text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              PR #{data.pullRequest.number}: {data.pullRequest.title}
            </a>
          ) : null}
          {data.issue && data.issueLink ? (
            <a
              href={data.issueLink}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-sm text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Issue #{data.issue.number}: {data.issue.title}
            </a>
          ) : null}
        </div>
      ) : null}
      <div className="border-t border-border pt-3">
        <p className="mb-1 font-semibold text-foreground">Why this code exists</p>
        {explanation ? (
          <div className="text-muted-foreground">
            <ChatMarkdown content={explanation} />
          </div>
        ) : (
          <>
            <p className="whitespace-pre-wrap text-muted-foreground">
              {data.commit.message.split("\n")[0]}
            </p>
            <p className="mt-1 text-muted-foreground">
              {data.projectBrain.message ??
                "Semantic AI context is currently unavailable for this line."}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
