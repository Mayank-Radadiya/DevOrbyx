import type { Repo } from "@/db";
import { OrgOverviewFrame } from "@/components/dashboard/org-overview-frame";
import { OrgOverviewLoading } from "@/components/dashboard/org-overview-loading";
import type { RecentRun } from "@/components/dashboard/org-overview-run";
import { OrgOverviewView } from "@/components/dashboard/org-overview-view";
import { RepoConnectPreview } from "@/components/repos/repo-connect-preview";
import { ReposIndexLoading, ReposIndexView } from "@/components/repos/repos-index-view";
import {
  longPath,
  longRepo,
  longWorkspaceName,
  workspaceName,
  workspaceSlug,
} from "./fixture-data";
import type { PreviewSelection } from "./manifest";

type Variant = PreviewSelection["variant"];
const appHref = `/dashboard/${workspaceSlug}`;
const apiHref = `/api/orgs/${workspaceSlug}`;
const epoch = "2026-12-15T14:00:00.000Z";
const failure = { status: 503, body: { error: "Fixture service unavailable." } };

const sampleRepo: Repo = {
  id: "preview-repo",
  orgId: workspaceSlug,
  githubRepoId: "1001",
  fullName: "orchard-lab/api",
  defaultBranch: "main",
  isActive: true,
  isPrivate: false,
  isSponsored: false,
  sponsorOrgId: null,
  aiIssueTriageEnabled: true,
  aiPrReviewEnabled: true,
  ingestionStatus: "ready",
  ingestionError: null,
  testCommand: null,
  lintCommand: null,
  createdAt: new Date(epoch),
  updatedAt: new Date(epoch),
};

const repos: Repo[] = [
  sampleRepo,
  {
    ...sampleRepo,
    id: "preview-web",
    githubRepoId: "1002",
    fullName: "orchard-lab/web",
    ingestionStatus: "indexing",
  },
  {
    ...sampleRepo,
    id: "preview-worker",
    githubRepoId: "1003",
    fullName: "orchard-lab/worker",
    ingestionStatus: "error",
  },
];

const stressRepos = Array.from({ length: 200 }, (_, index): Repo => {
  const repo = repos[index % repos.length];
  return {
    ...repo,
    id: index < repos.length ? repo.id : `preview-repo-${index}`,
    githubRepoId: String(1001 + index),
    fullName: index === 0 ? `orchard-lab/${longRepo}` : `${repo.fullName}-${index + 1}`,
    updatedAt: new Date(Date.parse(epoch) - index * 60_000),
  };
});

const runs: RecentRun[] = [
  {
    id: "run-1844",
    status: "executing",
    createdAt: "2026-12-15T13:56:00.000Z",
    repoId: repos[2].id,
    issueTitle: "Check queue backoff",
    nextStep: "Agent runs the tests",
    elapsed: "4 min",
    settledSpend: "$1.20",
  },
  {
    id: "run-1843",
    status: "awaiting_approval",
    createdAt: "2026-12-15T13:53:00.000Z",
    repoId: repos[1].id,
    issueTitle: "Label the retry button",
    proposal: {
      scope: "Update the button label in the retry view.",
      reviewer: "Jules Park",
      estimate: "$2.10",
      diff: {
        filename: "src/views/Retry.tsx",
        type: "Proposed",
        lines: [
          { kind: "delete", oldNumber: 27, text: "<button>Retry</button>" },
          { kind: "add", newNumber: 27, text: "<button>Retry request</button>" },
        ],
      },
    },
  },
  {
    id: "run-1842",
    status: "awaiting_approval",
    createdAt: "2026-12-15T13:42:00.000Z",
    repoId: sampleRepo.id,
    issueTitle: "Limit webhook retries",
    proposal: {
      scope: "Change the webhook retry limit. Maintainer approval is required.",
      reviewer: "Mina Patel",
      estimate: "$6.40",
      diff: {
        filename: "src/hooks/retry.ts",
        type: "Proposed",
        lines: [
          { kind: "delete", oldNumber: 18, text: "const maxRetries = 5" },
          { kind: "add", newNumber: 18, text: "const maxRetries = 3" },
        ],
      },
    },
  },
  {
    id: "run-1841",
    status: "auto_rejected",
    createdAt: "2026-12-15T13:36:00.000Z",
    repoId: sampleRepo.id,
    issueTitle: "Change production replicas",
    policyStop: "Gate 1 forbids edits matching infra/prod/**.",
  },
  {
    id: "run-1840",
    status: "paused_rogue_agent_rollback",
    createdAt: "2026-12-15T13:19:00.000Z",
    repoId: sampleRepo.id,
    issueTitle: "Adjust hook timeout",
    policyStop: "Gate 2 detected a change outside the approved paths.",
  },
  {
    id: "run-1839",
    status: "pr_opened",
    createdAt: "2026-12-15T13:08:00.000Z",
    repoId: sampleRepo.id,
    issueTitle: "Limit webhook retries in tests",
  },
];

const states = [
  { state: "populated", label: "Populated" },
  { state: "loading", label: "Loading" },
  { state: "empty", label: "Empty" },
  { state: "error", label: "Error" },
  { state: "stress", label: "Long names and 200 repositories" },
];

function previewRepos(state: string) {
  if (state === "stress") return stressRepos;
  if (state === "empty" || state === "loading" || state === "error") return [];
  return repos;
}

function overviewReads(state: string) {
  const hasRows = state !== "empty";
  return {
    [`${apiHref}/metrics?days=30`]:
      state === "error"
        ? failure
        : {
            body: {
              summary: {
                totalRuns: hasRows ? 6 : 0,
                prsOpened: hasRows ? 1 : 0,
                spendThisMonth: hasRows ? 420 : 0,
                totalPrReviews: hasRows ? 4 : 0,
                overallAiApprovalRate: hasRows ? 75 : 0,
                criticalViolations: hasRows ? 2 : 0,
              },
            },
          },
    [`${apiHref}/metrics/top-repos`]: {
      body: {
        mostActive: hasRows
          ? [{ repoId: sampleRepo.id, fullName: sampleRepo.fullName, totalPrReviews: 4 }]
          : [],
      },
    },
  };
}

function OverviewFixture({ state }: Variant) {
  if (state === "loading") return <OrgOverviewLoading />;
  const stress = state === "stress";
  const activatedRepos = state === "empty" ? [] : stress ? stressRepos : repos;
  const recentRuns = stress
    ? runs.map((run) => ({
        ...run,
        issueTitle: `${run.issueTitle} ${longRepo}`,
        proposal: run.proposal?.diff
          ? {
              ...run.proposal,
              diff: { ...run.proposal.diff, filename: longPath },
            }
          : run.proposal,
      }))
    : runs;

  return (
    <OrgOverviewFrame>
      <OrgOverviewView
        orgId={workspaceSlug}
        orgName={stress ? longWorkspaceName : workspaceName}
        slug={workspaceSlug}
        activatedRepos={activatedRepos}
        recentRuns={state === "empty" ? [] : recentRuns}
        costsHref={state === "empty" ? undefined : `${appHref}/settings/costs`}
        billing={
          state === "empty" || state === "error"
            ? undefined
            : {
                label: "December 2026",
                spent: state === "zero-cap" ? 0 : stress ? 1_234_567.89 : 420,
                cap: state === "zero-cap" ? 0 : state === "negative-headroom" ? 400 : 500,
              }
        }
      />
    </OrgOverviewFrame>
  );
}

function ReposIndexFixture({ state, role }: Variant) {
  if (state === "loading") return <ReposIndexLoading />;
  return (
    <ReposIndexView
      orgId={workspaceSlug}
      orgSlug={workspaceSlug}
      orgName={state === "stress" ? longWorkspaceName : workspaceName}
      canManage={role === "maintainer" || role === "owner"}
    />
  );
}

function RepoConnectFixture({ state, role }: Variant) {
  return (
    <RepoConnectPreview
      state={state}
      repos={previewRepos(state)}
      epoch={epoch}
      orgId={workspaceSlug}
      orgSlug={workspaceSlug}
      orgName={state === "stress" ? longWorkspaceName : workspaceName}
      githubInstallationId={state === "empty" ? null : "1010"}
      currentUserRole={role === "owner" ? "owner" : role === "maintainer" ? "maintainer" : "viewer"}
    />
  );
}

/** Describes the three Wave 1B screens for serial registration in the preview manifest. */
export const wave1b1PreviewScreens: readonly PreviewSelection["screen"][] = [
  {
    id: "workspace-overview",
    title: "Workspace overview",
    wave: 1,
    variants: [
      ...states,
      { state: "zero-cap", label: "Zero cap" },
      { state: "negative-headroom", label: "Over cap" },
    ].map(({ state, label }) => ({
      state,
      role: "owner",
      label,
      appHref: state === "populated" ? appHref : undefined,
      reads: overviewReads(state),
    })),
    load: async () => ({ default: OverviewFixture }),
  },
  {
    id: "repos-index",
    title: "Repositories",
    wave: 1,
    variants: [
      ...states.map((variant) => ({ ...variant, role: "owner" })),
      { state: "restricted", label: "Member inventory", role: "member" },
    ].map(({ state, label, role }) => ({
      state,
      role,
      label,
      appHref: state === "populated" || state === "restricted" ? `${appHref}/repos` : undefined,
      reads: {
        [`${apiHref}/repos`]: state === "error" ? failure : { body: previewRepos(state) },
      },
    })),
    load: async () => ({ default: ReposIndexFixture }),
  },
  {
    id: "repo-connect",
    title: "Connect repositories",
    wave: 1,
    variants: [
      ...states.map((variant) => ({ ...variant, role: "owner" })),
      { state: "restricted", label: "Member inventory", role: "member" },
    ].map(({ state, label, role }) => ({
      state,
      role,
      label,
      appHref:
        state === "populated" || state === "restricted" ? `${appHref}/repos/connect` : undefined,
    })),
    load: async () => ({ default: RepoConnectFixture }),
  },
];
