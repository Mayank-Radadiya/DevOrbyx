import type { ComponentType, ReactNode } from "react";
import { ApprovalClient } from "@/app/approve/[token]/approval-client";
import { NewOrgCard } from "@/app/dashboard/new/new-org-card";
import LegalConsentPage from "@/app/legal-consent/page";
import PrivacyPolicyPage from "@/app/legal/privacy/page";
import TermsOfServicePage from "@/app/legal/terms/page";
import NetworkDeniedPage from "@/app/network-denied/page";
import { RejectionClient } from "@/app/reject/[token]/rejection-client";
import { AdminHeader } from "@/components/admin/admin-header";
import { AdminOverviewView } from "@/components/admin/admin-overview-view";
import { KpiCards } from "@/components/admin/kpi-cards";
import { OpsMetrics } from "@/components/admin/ops-metrics";
import { OrgSearch } from "@/components/admin/org-search";
import { RecentActivityFeed } from "@/components/admin/recent-activity-feed";
import { SystemHealthTab } from "@/components/admin/system-health-tab";
import {
  GlobalFlagTable,
  OrganizationOverrideTable,
} from "@/components/features/feature-flag-tables";
import { InviteLanding } from "@/components/invites/invite-landing";
import { GithubInstallCard } from "@/components/onboarding/github-install-card";
import { OnboardingView } from "@/components/onboarding/onboarding-view";
import { OnboardingWizard } from "@/components/onboarding/self-serve/wizard";
import { SetupFrame } from "@/components/onboarding/setup-frame";
import { WelcomeNameOrgForm } from "@/components/orgs/welcome-name-org-form";
import { TooManyRequestsView } from "@/components/rate-limit/too-many-requests-view";
import { PageHeader } from "@/components/redesign/page-header";
import { RunTrack } from "@/components/redesign/run-track";
import { RunReviewView, type RunDetail } from "@/components/repos/run-review-view";
import { NotificationPreferences } from "@/components/settings/notification-preferences";
import { PrivacySettings } from "@/components/settings/privacy-settings";
import { PersonalSettingsNav, ProfileForm } from "@/components/settings/profile-form";
import { TokenList } from "@/components/settings/token-list";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { TemporalTelemetryData } from "@/lib/admin/telemetry";
import { longWorkspaceName, workspaceName, workspaceSlug } from "./fixture-data";
import type { PreviewSelection } from "./manifest";
import { previewClock } from "./preview-url";

type Screen = PreviewSelection["screen"];
type Variant = PreviewSelection["variant"];

const workspace = `/dashboard/${workspaceSlug}`;
const orgApi = `/api/orgs/${workspaceSlug}`;
const previewToken = "preview-only";
const repoId = "preview-repo";
const runId = "preview-run";
const repoName = "orchard-lab/orchard-hooks";
const runApi = `${orgApi}/repos/${repoId}/runs/${runId}`;
const prUrl = `https://github.com/${repoName}/pull/42`;
const user = {
  id: "preview-user",
  githubUsername: "jules-park",
  email: "jules@example.com",
  name: "Jules Park",
  emailVerified: true,
};
const org = {
  id: workspaceSlug,
  slug: workspaceSlug,
  name: workspaceName,
  githubInstallationId: "98",
};

function Frame({ title, state, children }: { title: string; state: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <PageHeader title={title} />
      {state === "loading" ? (
        <div role="status" aria-label={`Loading ${title}`} className="space-y-3">
          <Skeleton aria-hidden="true" className="h-12 bg-surface motion-reduce:animate-none" />
          <Skeleton aria-hidden="true" className="h-32 bg-surface motion-reduce:animate-none" />
        </div>
      ) : state === "error" && !children ? (
        <Alert variant="destructive">
          <AlertDescription>
            This page couldn’t be loaded. Reload the page to try again.
          </AlertDescription>
        </Alert>
      ) : (
        children
      )}
    </div>
  );
}

function Wizard({ state }: Variant) {
  return (
    <OnboardingWizard
      initialStep={state === "empty" ? 1 : 3}
      org={state === "empty" ? null : org}
    />
  );
}

function WorkspaceSetup({ state }: Variant) {
  if (state === "loading")
    return (
      <Frame title="Workspace onboarding" state={state}>
        {null}
      </Frame>
    );
  const step = state === "empty" ? 1 : 2;
  return (
    <OnboardingView
      org={{
        ...org,
        id: `${org.id}-${state}`,
        name: state === "stress" ? longWorkspaceName : org.name,
      }}
      userRole="owner"
      initialStep={step}
    />
  );
}

function workspaceReads(state: string): Variant["reads"] {
  const api = `${orgApi}-${state}`;
  return {
    [`${api}/repos`]: { body: [] },
    [`${api}/repos/available`]:
      state === "error"
        ? {
            body: {
              error:
                "GitHub could not list repositories. Verify installation permissions and retry.",
            },
            status: 503,
          }
        : {
            body:
              state === "empty"
                ? []
                : [{ github_repo_id: 42, full_name: repoName, default_branch: "main" }],
          },
  };
}

function Account({ state, section }: { state: string; section: "profile" | "privacy" | "tokens" }) {
  const title = {
    profile: "User Profile & Preferences",
    privacy: "Data & Privacy",
    tokens: "Personal Access Tokens",
  }[section];
  return (
    <>
      <div className="mx-auto max-w-4xl px-4 pt-8 sm:px-6">
        <PersonalSettingsNav active={section} />
      </div>
      <Frame title={title} state={state}>
        {state === "error" ? null : section === "privacy" ? (
          <PrivacySettings user={user} />
        ) : section === "profile" ? (
          <>
            <ProfileForm user={user} />
            <NotificationPreferences />
          </>
        ) : (
          <TokenList
            initialTokens={
              state === "empty"
                ? []
                : [
                    {
                      id: "preview-pat",
                      name: "Local CLI",
                      prefix: "preview",
                      createdAt: previewClock,
                      expiresAt: null,
                      lastUsedAt: previewClock,
                    },
                  ]
            }
          />
        )}
      </Frame>
    </>
  );
}

function Overview({ state }: Variant) {
  const populated = state === "populated";
  const count = populated ? 14 : 0;
  const queue = {
    name: "preview-queue",
    workflowType: "ReviewWorkflow",
    runningCount: count,
    status: "normal",
  } as const;
  const temporal: TemporalTelemetryData = {
    isConnected: state !== "error",
    clusterAddress: "preview",
    status: state === "error" ? "unreachable" : "healthy",
    activeQueues: { ingestion: queue, prReview: queue, issueTriage: queue },
    totalRunningWorkflows: count,
    latencyMs: 12,
    lastChecked: new Date(previewClock),
  };
  return (
    <>
      <AdminHeader />
      <Frame title="Platform Telemetry & System Health" state={state}>
        <AdminOverviewView
          overview={
            <div className="space-y-6">
              <KpiCards
                kpis={{
                  totalUsers: count,
                  totalOrgs: count,
                  activeOrgs: count,
                  totalRepos: count,
                  syncedActiveRepos: count,
                  totalAiActions: count,
                  aiActionsBreakdown: { prReviews: count, issueTriages: 0 },
                  cachedAt: previewClock,
                  isStale: false,
                  status: state === "error" ? "unavailable" : "healthy",
                }}
              />
              <RecentActivityFeed
                initialActivities={
                  populated
                    ? [
                        {
                          id: "preview-activity",
                          type: "organization_created",
                          title: workspaceName,
                          subtitle: workspaceSlug,
                          badgeText: "New organization",
                          timestamp: new Date(previewClock),
                        },
                      ]
                    : []
                }
              />
            </div>
          }
          health={
            <SystemHealthTab initialMaintenanceMode={false} initialTemporalTelemetry={temporal} />
          }
          tenants={<OrgSearch />}
          live={
            <OpsMetrics
              overview={{
                activeRunsCount: 0,
                totalActiveRepos: 0,
                errorRate24h: 0,
                failedRuns24h: 0,
                totalRuns24h: count,
                activeRuns: [],
                repos: [],
                isStale: false,
                status: state === "error" ? "unavailable" : "healthy",
              }}
              temporal={temporal}
            />
          }
        />
      </Frame>
    </>
  );
}

function Features({ state }: Variant) {
  const empty = state === "empty";
  return (
    <>
      <AdminHeader />
      <Frame title="Feature Previews" state={state}>
        {state === "error" ? null : (
          <>
            <GlobalFlagTable
              flags={
                empty
                  ? []
                  : [
                      {
                        key: "repo-preview",
                        description: "Preview repository indexing",
                        isEnabled: true,
                      },
                    ]
              }
            />
            <OrganizationOverrideTable
              overrides={
                empty
                  ? []
                  : [
                      {
                        featureKey: "repo-preview",
                        isEnabled: false,
                        orgId: org.id,
                        orgName: state === "stress" ? longWorkspaceName : org.name,
                      },
                    ]
              }
            />
          </>
        )}
      </Frame>
    </>
  );
}

function Invite({ state }: Variant) {
  return (
    <InviteLanding
      invite={
        state === "expired-token" || state === "error"
          ? null
          : {
              email: user.email,
              role: "maintainer",
              orgName: state === "stress" ? longWorkspaceName : org.name,
              orgSlug: org.slug,
            }
      }
      currentUser={
        state === "wrong-account"
          ? { email: "other@example.com" }
          : state === "empty"
            ? undefined
            : user
      }
      token={previewToken}
      initialAccepted={state === "accepted"}
    />
  );
}

const decisionRun = { id: "run-1840", title: "Adjust hook timeout", repoName };
const decisionRunHref = `${workspace}/repos/${repoId}/runs/${decisionRun.id}`;

function Approve({ state }: Variant) {
  return (
    <SetupFrame>
      <ApprovalClient
        token={previewToken}
        autoSubmit={false}
        runHref={decisionRunHref}
        initialRunDetails={state === "empty" ? undefined : decisionRun}
        initialState={{
          status:
            state === "expired-token"
              ? "expired"
              : state === "populated"
                ? "success"
                : state === "error"
                  ? "error"
                  : "pending",
        }}
      />
    </SetupFrame>
  );
}

function Reject({ state }: Variant) {
  return (
    <SetupFrame>
      <RejectionClient
        token={previewToken}
        runHref={decisionRunHref}
        initialRunDetails={
          state === "empty"
            ? undefined
            : { ...decisionRun, planSummary: "Apply exponential backoff to webhook retries." }
        }
        initialState={{
          status:
            state === "success"
              ? "success"
              : state === "expired-token"
                ? "expired"
                : state === "error"
                  ? "error"
                  : "idle",
        }}
      />
    </SetupFrame>
  );
}

const completedRun: RunDetail = {
  id: runId,
  status: "completed",
  issueId: null,
  planEditHistory: null,
  rejectionReason: null,
  plan: {
    summary: "Respect webhook retry limits",
    steps: [{ id: "retry", description: "Bound retries to three attempts." }],
  },
  modelName: null,
  totalCost: "0.14",
  branchName: "fix/webhook-retries",
  prUrl,
  prNumber: 42,
};

function Track({ state }: Variant) {
  return (
    <Frame title="My claim" state={state}>
      {state === "error" ? null : state === "initiator-only" || state === "empty" ? (
        <RunTrack
          mode="summary"
          status={state === "empty" ? "awaiting_approval" : "completed"}
          prUrl={state === "empty" ? null : prUrl}
          prNumber={state === "empty" ? null : 42}
          className="rounded-xl border border-hairline bg-panel p-4"
        />
      ) : (
        <RunReviewView
          orgId={org.id}
          repoId={repoId}
          runId={runId}
          initialRun={completedRun}
          userRole="owner"
          repoFullName={repoName}
        />
      )}
    </Frame>
  );
}

const populated = { state: "populated", label: "Populated" };
const loading = { state: "loading", label: "Loading" };
const empty = { state: "empty", label: "Empty" };
const error = { state: "error", label: "Error" };
const stress = { state: "stress", label: "Long workspace name" };
const expired = { state: "expired-token", label: "Expired token" };
const standard = [populated, loading, empty, error];

function screen(
  id: string,
  title: string,
  href: string,
  View: ComponentType<Variant>,
  states: readonly Pick<Variant, "state" | "label">[] = standard,
  getReads?: (state: string) => Variant["reads"]
): Screen {
  return {
    id,
    title,
    wave: 2,
    variants: states.map((variant) => ({
      ...variant,
      role: variant.state === "initiator-only" ? "initiator" : "owner",
      appHref: variant.state === "populated" ? href : undefined,
      reads: getReads?.(variant.state),
    })),
    load: async () => ({ default: View }),
  };
}

/** Provides synthetic Wave 2B views without binding the live routes’ server actions. */
export const wave2b1PreviewScreens: readonly Screen[] = [
  screen("self-serve-onboarding", "Set up your workspace", "/onboarding", Wizard, [
    populated,
    empty,
  ]),
  screen(
    "workspace-onboarding",
    "Workspace onboarding",
    `${workspace}/onboarding`,
    WorkspaceSetup,
    [...standard, stress],
    workspaceReads
  ),
  screen(
    "workspace-onboarding-step",
    "Activate a repository",
    `${workspace}/onboarding/2`,
    WorkspaceSetup,
    [populated, error, stress],
    workspaceReads
  ),
  screen(
    "workspace-welcome",
    "Name your organization",
    `${workspace}/welcome`,
    ({ state }) => (
      <SetupFrame>
        <div className="rounded-xl border border-hairline bg-panel p-6">
          <WelcomeNameOrgForm
            orgId={org.id}
            orgSlug={org.slug}
            initialName={state === "empty" ? "" : org.name}
          />
        </div>
      </SetupFrame>
    ),
    [populated, empty]
  ),
  screen(
    "workspace-create",
    "Create your organization",
    "/dashboard/new",
    () => (
      <SetupFrame>
        <NewOrgCard />
      </SetupFrame>
    ),
    [{ state: "populated", label: "Ready to create" }]
  ),
  screen(
    "github-install",
    "Create an organization for GitHub",
    "/dashboard/github/install",
    ({ state }) =>
      state === "populated" ? (
        <GithubInstallCard installationId="98" state={previewToken} />
      ) : (
        <GithubInstallCard error="Sign in with the GitHub account that administers this installation and try again." />
      ),
    [populated, error]
  ),
  screen(
    "account-profile",
    "Profile and preferences",
    "/settings/profile",
    (variant) => <Account {...variant} section="profile" />,
    [populated, loading, error],
    () => ({ "/api/user/preferences": { body: { theme: "system" } } })
  ),
  screen(
    "account-privacy",
    "Data & Privacy",
    "/settings/privacy",
    (variant) => <Account {...variant} section="privacy" />,
    [populated, loading, error]
  ),
  screen("account-tokens", "Personal access tokens", "/settings/tokens", (variant) => (
    <Account {...variant} section="tokens" />
  )),
  screen("admin-overview", "Platform telemetry", "/admin/overview", Overview),
  screen("admin-features", "Feature previews", "/admin/features", Features, [...standard, stress]),
  screen("invite-landing", "Workspace invitation", "/invites/preview-only", Invite, [
    populated,
    { ...empty, label: "Signed out" },
    { state: "wrong-account", label: "Wrong account" },
    expired,
    { state: "accepted", label: "Accepted" },
    stress,
  ]),
  screen("approve-link", "Approve run", "/approve/preview-only", Approve, [...standard, expired]),
  screen("reject-link", "Reject run", "/reject/preview-only", Reject, [
    populated,
    empty,
    error,
    expired,
    { state: "success", label: "Run rejected" },
  ]),
  screen(
    "track-claim",
    "My claim",
    "/track/preview-run",
    Track,
    [...standard, { state: "initiator-only", label: "Initiator-only claim" }],
    (state) =>
      state === "populated" ? { [`${runApi}/events`]: { body: { events: [] } } } : undefined
  ),
  screen("legal-privacy", "Privacy policy", "/legal/privacy", PrivacyPolicyPage, [populated]),
  screen("legal-terms", "Terms of service", "/legal/terms", TermsOfServicePage, [populated]),
  screen("legal-consent", "Legal consent", "/legal-consent", LegalConsentPage, [populated]),
  screen("network-denied", "Network access denied", "/network-denied", NetworkDeniedPage, [
    populated,
  ]),
  screen(
    "rate-limited",
    "Too many requests",
    "/too-many-requests",
    ({ state }) => <TooManyRequestsView initialRetryAfter={state === "ready" ? 0 : 60} />,
    [populated, { state: "ready", label: "Ready to retry" }]
  ),
];
