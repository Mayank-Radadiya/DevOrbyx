import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/redesign/page-header";
import { Badge } from "@/components/ui/badge";
import { getRunStatusMeta } from "@/lib/runs/status-meta";
import type { RunDetail, RunReviewMetadata } from "./run-review-types";

type HeaderRun = Pick<
  RunDetail,
  "id" | "status" | "modelName" | "branchName" | "prUrl" | "prNumber" | "previewUrl"
>;

const date = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const linkClass =
  "inline-flex min-h-(--target) items-center rounded-md text-caption font-medium text-primary hover:underline";

/** Pairs the recorded status and PR with the context for this run. */
export function RunReviewHeader({
  run,
  repoFullName,
  metadata,
}: {
  run: HeaderRun;
  repoFullName: string;
  metadata?: RunReviewMetadata;
}) {
  const { label, variant } = getRunStatusMeta(run.status);
  const blocked = run.status === "paused_rogue_agent_rollback";
  const status = (
    <Badge
      data-testid="run-review-status"
      variant={
        run.status === "completed"
          ? "success"
          : run.status === "awaiting_approval" || run.status === "paused_budget_exceeded"
            ? "warning"
            : variant
      }
      className="h-auto max-w-full whitespace-normal"
    >
      {blocked ? "Blocked at Gate 2" : label}
    </Badge>
  );
  const actions = (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      {run.prUrl && (
        <a
          href={run.prUrl}
          target="_blank"
          rel="noreferrer"
          data-testid="run-pr-link"
          className={linkClass}
        >
          PR#{run.prNumber ?? "?"} ↗
        </a>
      )}
      {run.previewUrl && (
        <a
          href={run.previewUrl}
          target="_blank"
          rel="noreferrer"
          data-testid="run-preview-link"
          className={linkClass}
        >
          Preview: [click to test] ↗
        </a>
      )}
    </div>
  );
  const details = (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-caption text-text-muted wrap-anywhere">
      {metadata && (
        <code title={run.id} translate="no">
          {run.id.slice(0, 8)}
        </code>
      )}
      {metadata && <span>{repoFullName}</span>}
      {metadata?.actorUsername && <span>@{metadata.actorUsername}</span>}
      {metadata && (
        <time dateTime={metadata.createdAt}>{date.format(new Date(metadata.createdAt))} UTC</time>
      )}
      {run.modelName && (
        <span>
          model: <code translate="no">{run.modelName}</code>
        </span>
      )}
      {run.branchName && (
        <span>
          branch: <code translate="no">{run.branchName}</code>
        </span>
      )}
    </span>
  );

  if (!metadata) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {status}
        {details}
        {actions}
      </div>
    );
  }

  return (
    <PageHeader
      breadcrumb={
        <Link
          href={metadata.runsHref}
          className="inline-flex min-h-(--target) items-center gap-2 rounded-md text-caption text-text-muted hover:text-text hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> Back to runs
        </Link>
      }
      title="Run Review"
      description={details}
      action={
        <div className="flex flex-wrap items-center gap-3">
          {status}
          {actions}
        </div>
      }
    />
  );
}
