import { RunReviewLoading } from "@/app/dashboard/[slug]/repos/[repoId]/runs/[runId]/run-review-loading";
import { PageHeader } from "@/components/redesign/page-header";
import { RepoOverviewView } from "@/components/repos/repo-overview-view";
import { RepoSubnav } from "@/components/repos/repo-subnav";
import { RunReviewView, type RunDetail } from "@/components/repos/run-review-view";
import { RunsListHeader } from "@/components/repos/runs-list-header";
import { RunsListView, type RunListItem } from "@/components/repos/runs-list-view";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { RunEvent } from "@/lib/hooks/use-run-events";
import { longPath, longRepo, workspaceName, workspaceSlug } from "./fixture-data";
import type { PreviewSelection } from "./manifest";

type Variant = PreviewSelection["variant"];
const org = { id: workspaceSlug, slug: workspaceSlug, name: workspaceName };
const time = "2026-12-15T14:00:00.000Z";
const repo = {
  id: "preview-repo",
  fullName: "orchard-lab/api",
  defaultBranch: "trunk",
  isActive: true,
  ingestionStatus: "ready",
  updatedAt: time,
};
const base = `/dashboard/${org.slug}/repos/${repo.id}`;
const runsHref = `${base}/runs`;
const runId = "run-1840";
const apiRunsHref = `/api/orgs/${org.id}/repos/${repo.id}/runs`;
const statuses = [
  "awaiting_approval",
  "executing",
  "completed",
  "paused_rogue_agent_rollback",
  "paused_budget_exceeded",
  "queued",
];
const initialRuns: RunListItem[] = [
  { id: runId, status: statuses[0], issueTitle: "Adjust hook timeout", totalCost: "0.0512" },
  { id: "run-1841", status: statuses[1], issueTitle: "Check queue backoff", totalCost: "1.20" },
  {
    id: "run-1839",
    status: statuses[2],
    issueTitle: "Limit webhook retries",
    totalCost: "3.78",
    prUrl: "https://github.com/orchard-lab/api/pull/42",
    prNumber: 42,
  },
].map((item) => ({ ...item, actorUsername: "jules-park", createdAt: "2026-12-15T13:19:00.000Z" }));

const stressRuns: RunListItem[] = Array.from({ length: 200 }, (_, index) => ({
  ...initialRuns[index % initialRuns.length],
  id: `run-${2000 + index}`,
  issueTitle: index === 0 ? longRepo : `Check webhook retries for worker ${index + 1}`,
  totalCost: index === 0 ? "1234567.8901" : "19.20",
}));

const states = [
  { state: "populated", label: "Populated" },
  { state: "loading", label: "Loading" },
  { state: "empty", label: "Empty" },
  { state: "error", label: "Error" },
];
const variants = states.map((state) => ({ ...state, role: "owner" }));

function Placeholder({
  state,
  title,
  review = false,
}: {
  state: string;
  title: string;
  review?: boolean;
}) {
  return (
    <div className="grid gap-4">
      <PageHeader title={title} />
      {state === "loading" ? (
        review ? (
          <RunReviewLoading />
        ) : (
          <div role="status" aria-label={`Loading ${title.toLowerCase()}`} className="grid gap-3">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-14 w-full motion-reduce:animate-none" />
            ))}
          </div>
        )
      ) : (
        <Alert variant="destructive">
          <AlertTitle>
            {review ? "Run details could not be loaded" : `${title} could not be loaded`}
          </AlertTitle>
          <AlertDescription>Try loading this page again.</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

function OverviewFixture({ state }: Variant) {
  const empty = state === "empty";
  const error = state === "error";
  return (
    <>
      <div className="px-4 pt-4 sm:px-8">
        <RepoSubnav slug={org.slug} repoId={repo.id} />
      </div>
      {state === "loading" ? (
        <div className="px-4 py-6 sm:px-8">
          <Placeholder state={state} title="Repository overview" />
        </div>
      ) : (
        <RepoOverviewView
          org={org}
          repo={
            error
              ? {
                  ...repo,
                  ingestionStatus: "error",
                  ingestionError: "The installation could not index the default branch.",
                }
              : repo
          }
          userRole="owner"
          openIssueCount={empty ? 0 : 1}
          runCount={empty ? 0 : initialRuns.length}
          recentRuns={
            empty ? [] : initialRuns.map((run) => ({ ...run, createdAt: String(run.createdAt) }))
          }
          openIssues={
            empty
              ? []
              : [
                  {
                    id: "preview-issue",
                    number: 84,
                    title: "Adjust hook timeout",
                    classification: "bug",
                    difficulty: "low",
                    confidence: 0.92,
                  },
                ]
          }
          ciFailures={
            empty
              ? []
              : [
                  {
                    id: "ci-1",
                    eventType: "workflow_run",
                    jobName: "Webhook integration",
                    commitSha: "7d04538",
                    branchName: "trunk",
                    logUrl: null,
                    status: "unresolved",
                    createdAt: time,
                  },
                ]
          }
        />
      )}
    </>
  );
}

function RunsFixture({ state }: Variant) {
  const runs = state === "stress" ? stressRuns : state === "empty" ? [] : initialRuns;
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-5 px-4 py-6 sm:px-8">
      {state === "loading" || state === "error" ? (
        <Placeholder state={state} title="Agent Runs" />
      ) : (
        <>
          <RunsListHeader
            org={org}
            repo={state === "stress" ? { ...repo, fullName: longRepo } : repo}
            canStart
          />
          <RunsListView
            initialRuns={runs}
            asOf={time}
            statuses={statuses}
            total={runs.length}
            totalPages={1}
            page={1}
            activeStatus={null}
            basePath={runsHref}
          />
        </>
      )}
    </div>
  );
}

const reason = "Gate B blocked a change to infra/production/hooks.tf outside the approved paths.";
const gateEvents = [
  {
    event_type: "plan_generated",
    summary_text: "Drafted a timeout adjustment",
    timestamp: "2026-12-15T13:20:00.000Z",
  },
  {
    event_type: "gate_a_passed",
    summary_text: "The proposed file is in scope",
    timestamp: "2026-12-15T13:21:00.000Z",
  },
];
const postApprovalEvents = [
  { event_type: "status_changed", summary_text: "approved", timestamp: "2026-12-15T13:23:00.000Z" },
  {
    event_type: "agent_loop_completed",
    summary_text: "Sandbox work finished",
    timestamp: "2026-12-15T13:24:00.000Z",
  },
];

function reviewEvents(state: string): RunEvent[] {
  const events =
    state === "gate-2-drift"
      ? [
          ...gateEvents,
          ...postApprovalEvents,
          {
            event_type: "gate_b_rejected",
            summary_text: reason,
            timestamp: "2026-12-15T13:25:00.000Z",
          },
        ]
      : state === "over-budget"
        ? [...gateEvents, ...postApprovalEvents]
        : gateEvents;
  return state === "empty"
    ? []
    : events.map((event, index) => ({
        ...event,
        id: `event-${index}`,
        org_id: org.id,
        repo_id: repo.id,
        run_id: runId,
        cost_delta: 0,
        actor_id: null,
      }));
}

function ReviewFixture({ state, role }: Variant) {
  const empty = state === "empty";
  const drift = state === "gate-2-drift";
  const over = state === "over-budget";
  const run: RunDetail = {
    id: runId,
    issueId: "preview-issue",
    status: drift
      ? "paused_rogue_agent_rollback"
      : over
        ? "paused_budget_exceeded"
        : empty
          ? "queued"
          : "awaiting_approval",
    rejectionReason: drift ? reason : null,
    plan: empty
      ? null
      : {
          summary: "Adjust hook timeout",
          steps: [
            {
              id: "1",
              description: "Adjust the webhook timeout and verify retry behavior",
              files: ["src/hooks/timeout.ts"],
            },
          ],
          gateBViolations: drift
            ? [{ code: "out_of_scope", message: reason, file_path: "infra/production/hooks.tf" }]
            : [],
        },
    planEditHistory: [],
    totalCost: empty ? null : over ? "10.2300" : "3.5200",
    branchName: empty ? null : "agent/hook-timeout",
    modelName: empty ? null : "gpt-4o",
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl px-4 py-5 sm:px-8">
      {state === "loading" || state === "error" ? (
        <Placeholder state={state} title="Run Review" review />
      ) : (
        <RunReviewView
          orgId={org.id}
          repoId={repo.id}
          runId={runId}
          initialRun={run}
          initialEvents={reviewEvents(state)}
          userRole={role === "viewer" ? "viewer" : "owner"}
          repoFullName={repo.fullName}
          metadata={{
            runsHref,
            createdAt: "2026-12-15T13:19:00.000Z",
            actorUsername: "jules-park",
            approvedByUserId: drift || over ? "mina-patel" : null,
          }}
          monthlySpend={empty ? null : { spent: over ? 510 : 420, cap: 500 }}
          remainingBudget={empty ? null : over ? -10 : 80}
          costEstimate={
            empty ? null : { model: "gpt-4o", totalMinUsd: 2.1, totalMaxUsd: 6.4, steps: [] }
          }
          diffs={
            drift
              ? [
                  {
                    filename: "infra/production/hooks.tf",
                    type: "Observed drift",
                    lines: [
                      { kind: "delete", oldNumber: 42, text: "  timeout_seconds = 30" },
                      { kind: "add", newNumber: 42, text: "  timeout_seconds = 90" },
                    ],
                  },
                ]
              : state === "populated"
                ? [
                    {
                      filename: "src/hooks/timeout.ts",
                      type: "Proposed",
                      lines: [
                        { kind: "delete", oldNumber: 8, text: "const timeoutSeconds = 30" },
                        { kind: "add", newNumber: 8, text: "const timeoutSeconds = 45" },
                        { kind: "context", oldNumber: 9, newNumber: 9, text: `// ${longPath}` },
                      ],
                    },
                  ]
                : []
          }
        />
      )}
    </div>
  );
}

/** Exposes the Wave 1B part 2 screens for registration in the preview manifest. */
export const wave1b2PreviewScreens: readonly PreviewSelection["screen"][] = [
  {
    id: "repo-overview",
    title: "Repository overview",
    wave: 1,
    variants,
    load: async () => ({ default: OverviewFixture }),
  },
  {
    id: "runs-list",
    title: "Repository runs",
    wave: 1,
    variants: [...variants, { state: "stress", label: "200 runs", role: "owner" }].map(
      (variant) => ({
        ...variant,
        reads: {
          [`/api/orgs/${org.id}/repos/${repo.id}/issues?page=1&pageSize=100`]: {
            body: { data: [{ id: "preview-issue", number: 84, title: "Adjust hook timeout" }] },
          },
        },
      })
    ),
    load: async () => ({ default: RunsFixture }),
  },
  {
    id: "run-review",
    title: "Run Review",
    wave: 1,
    variants: [
      ...variants,
      { state: "gate-2-drift", label: "Gate 2 drift", role: "owner" },
      { state: "gate-2-drift", label: "Gate 2 drift, read-only", role: "viewer" },
      { state: "over-budget", label: "Over budget", role: "owner" },
    ].map((variant) => ({
      ...variant,
      reads: {
        [`${apiRunsHref}/${runId}/events`]: { body: { events: reviewEvents(variant.state) } },
      },
    })),
    load: async () => ({ default: ReviewFixture }),
  },
];
