import type { Message } from "ai/react";
import type { ComponentType, ReactNode } from "react";
import {
  SecretsTable,
  type LeakedSecretItem,
} from "@/app/dashboard/[slug]/repos/[repoId]/secrets/secrets-table";
import {
  RepoSettingsView,
  type RepoSettingsTab,
} from "@/app/dashboard/[slug]/repos/[repoId]/settings/repo-settings-view";
import { AnalyticsView } from "@/components/analytics/analytics-view";
import type { RepoMetricPoint } from "@/components/analytics/types";
import { ChatWelcomeView } from "@/components/chat/chat-welcome-view";
import { RepoCodeView } from "@/components/code-viewer/repo-code-view";
import { RepoDependenciesView } from "@/components/dependencies/repo-dependencies-view";
import { IssueDetailView } from "@/components/issues/issue-detail-view";
import { PageHeader } from "@/components/redesign/page-header";
import { RemediationTaskTable } from "@/components/remediations/task-table";
import { NewChatButton } from "@/components/repos/new-chat-button";
import { RepoAskView } from "@/components/repos/repo-ask-view";
import { RepoChatView } from "@/components/repos/repo-chat-view";
import { RepoIssuesView, type RepoIssueRow } from "@/components/repos/repo-issues-view";
import { SessionSidebar } from "@/components/repos/session-sidebar";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { DependencyVulnerability } from "@/db";
import type { RemediationTaskItem } from "@/lib/validations/remediation";
import { longPath, longRepo, workspaceSlug } from "./fixture-data";
import type { PreviewSelection } from "./manifest";
import type { PreviewRelativeMetricRead } from "./preview-browser-runtime";
import { previewClock } from "./preview-url";

type Screen = PreviewSelection["screen"];
type Variant = PreviewSelection["variant"];

const orgId = workspaceSlug;
const slug = workspaceSlug;
const repoId = "preview-repo";
const repoFullName = "orchard-lab/orchard-hooks";
const scope = { orgId, repoId };
const base = `/dashboard/${slug}/repos/${repoId}`;
const api = `/api/orgs/${orgId}/repos/${repoId}`;
const sessionId = "preview-session";
const issueId = "preview-issue";
const timestamp = new Date(previewClock);

function sampleRows<T>(state: string, row: (index: number) => T): T[] {
  return Array.from({ length: state === "stress" ? 200 : state === "empty" ? 0 : 3 }, (_, index) =>
    row(index)
  );
}

function Frame({ title, state, children }: { title: string; state: string; children: ReactNode }) {
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-5 px-4 py-6 sm:px-8">
      <PageHeader title={title} />
      {state === "loading" ? (
        <div role="status" aria-label={`Loading ${title}`} className="grid gap-2">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} aria-hidden="true" className="h-12 motion-reduce:animate-none" />
          ))}
        </div>
      ) : state === "error" ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn’t load {title.toLowerCase()}</AlertTitle>
        </Alert>
      ) : (
        children
      )}
    </div>
  );
}

function IssuesFixture({ state }: Variant) {
  const issues = sampleRows<RepoIssueRow>(state, (index) => ({
    id: index === 0 ? issueId : `issue-${index}`,
    githubIssueNumber: index + 48,
    title: state === "stress" && index === 0 ? longRepo : `Check webhook retry ${index + 1}`,
    state: index % 3 ? "open" : "closed",
    authorGithubUsername: "jules-park",
    labels: ["webhooks"],
    aiTriage: { classification: "bug", priority: "medium", potential_culprit_files: [longPath] },
    createdAt: previewClock,
    updatedAt: previewClock,
  }));
  return (
    <Frame title="Issues" state={state}>
      <RepoIssuesView issues={issues} orgSlug={slug} {...scope} />
    </Frame>
  );
}

function IssueFixture({ state, role }: Variant) {
  if (state === "loading" || state === "error") {
    return (
      <Frame title="Issue" state={state}>
        {null}
      </Frame>
    );
  }
  return (
    <IssueDetailView
      {...scope}
      slug={slug}
      hasNamedRepo
      canStartRun={role !== "viewer"}
      issue={{
        id: issueId,
        githubIssueNumber: 48,
        title: state === "stress" ? longRepo : "Webhook retries ignore the configured backoff",
        body: state === "empty" ? null : `Respect the retry schedule configured in ${longPath}.`,
        state: "open",
        labels: ["webhooks"],
        authorGithubUsername: "jules-park",
        aiTriage: state === "empty" ? null : { classification: "bug", priority: "medium" },
      }}
    />
  );
}

function sampleMessages(state: string): Message[] {
  return sampleRows(state, (index) => ({
    id: `message-${index}`,
    role: index % 2 === 0 ? "user" : "assistant",
    content:
      index % 2 === 0
        ? "Where is the webhook retry configured?"
        : `See \`${state === "stress" ? longPath : "src/hooks/retry.ts"}\` for the retry policy.`,
  }));
}

function ChatFixture({ state }: Variant) {
  if (state === "loading")
    return (
      <Frame title="Project Brain" state={state}>
        {null}
      </Frame>
    );
  return (
    <div className="flex min-w-0 flex-col md:flex-row">
      <SessionSidebar {...scope} slug={slug} />
      <div className="min-w-0 flex-1">
        <ChatWelcomeView
          slug={slug}
          repoId={repoId}
          header={
            <PageHeader
              title="Project Brain"
              description="Saved conversations about this repository."
            />
          }
          action={<NewChatButton {...scope} slug={slug} size="default" />}
        />
      </div>
    </div>
  );
}

function SessionFixture({ state }: Variant) {
  return (
    <div className="flex min-w-0 flex-col md:flex-row">
      <SessionSidebar {...scope} slug={slug} activeSessionId={sessionId} />
      <div className="min-w-0 flex-1 p-4">
        {state === "loading" || state === "error" ? (
          <Frame title="Project Brain" state={state}>
            {null}
          </Frame>
        ) : (
          <RepoChatView
            {...scope}
            sessionId={sessionId}
            repoFullName={repoFullName}
            userRole="owner"
            initialMessages={sampleMessages(state)}
          />
        )}
      </div>
    </div>
  );
}

function AskFixture({ state }: Variant) {
  return (
    <Frame title="Ask Project Brain" state={state}>
      <RepoAskView
        {...scope}
        repoFullName={state === "stress" ? longRepo : repoFullName}
        userRole="owner"
        initialMessages={sampleMessages(state)}
      />
    </Frame>
  );
}

function CodeFixture({ state }: Variant) {
  if (state === "loading")
    return (
      <Frame title="Code" state={state}>
        {null}
      </Frame>
    );
  const error = state === "error" || state === "binary";
  const file = state === "empty" ? "" : state === "stress" ? longPath : "src/hooks/retry.ts";
  const code =
    error || state === "empty"
      ? null
      : state === "empty-file"
        ? ""
        : sampleRows(
            state,
            (index) =>
              `export const retryDelay${index} = "${index === 0 && state === "stress" ? longPath : "250ms"}";`
          ).join("\n");
  return (
    <RepoCodeView
      {...scope}
      file={file}
      refName={state === "stress" ? longRepo : "trunk"}
      code={code}
      loadError={
        state === "binary"
          ? "This binary file cannot be previewed."
          : error
            ? "The requested file could not be loaded."
            : null
      }
      truncated={state === "stress"}
    />
  );
}

function DependenciesFixture({ state, role }: Variant) {
  if (state === "loading" || state === "error")
    return (
      <Frame title="Software Composition Analysis (SCA)" state={state}>
        {null}
      </Frame>
    );
  const severities = ["critical", "high", "medium", "low", "unknown"] as const;
  const findings = sampleRows<DependencyVulnerability>(state, (index) => ({
    id: `dependency-${index}`,
    repoId,
    packageName: state === "stress" && index === 0 ? longRepo : `@orchard/webhooks-${index}`,
    version: "1.0.0",
    ecosystem: "npm",
    vulnerabilityId: `GHSA-preview-${index}`,
    severity: severities[index % severities.length],
    fixedIn: index % 2 === 0 ? "1.0.1" : null,
    status: "open",
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
  return (
    <RepoDependenciesView
      orgSlug={slug}
      repoId={repoId}
      initialVulnerabilities={findings}
      canEdit={role !== "viewer"}
    />
  );
}

function SecretsFixture({ state, role }: Variant) {
  const secrets = sampleRows<LeakedSecretItem>(state, (index) => ({
    id: `secret-${index}`,
    commitSha: "c9ad713",
    filePath: state === "stress" ? longPath : "src/hooks/config.ts",
    lineNumber: 12 + index,
    secretType: "API token",
    status: index % 2 ? "resolved" : "open",
    createdAt: previewClock,
  }));
  return (
    <Frame title="Leaked Secrets" state={state}>
      <SecretsTable {...scope} initialSecrets={secrets} canTriage={role !== "viewer"} />
    </Frame>
  );
}

function remediationTasks(state: string) {
  return sampleRows<RemediationTaskItem>(state, (index) => ({
    id: `task-${index}`,
    ...scope,
    guardrailLogId: `log-${index}`,
    status: index % 2 ? "failed" : "committed",
    prUrl: index % 2 ? null : "https://github.com/orchard-lab/orchard-hooks/pull/42",
    errorMessage: index % 2 ? "The sandbox could not apply the patch." : null,
    createdAt: previewClock,
    updatedAt: previewClock,
    violation: {
      id: `log-${index}`,
      severity: "critical",
      filePath: state === "stress" ? longPath : "src/hooks/retry.ts",
      guardrailName: "Webhook retry policy",
    },
  }));
}

function RemediationsFixture({ state, role }: Variant) {
  return (
    <Frame title="Agentic Auto-Remediation" state={state}>
      <RemediationTaskTable
        {...scope}
        orgSlug={slug}
        initialTasks={remediationTasks(state)}
        canTrigger={role !== "viewer"}
      />
    </Frame>
  );
}

function SettingsFixture({ state, role }: Variant) {
  if (state === "loading" || state === "error")
    return (
      <Frame title="Repository settings" state={state}>
        {null}
      </Frame>
    );
  const activeTab: RepoSettingsTab =
    state === "model" || state === "danger" || state === "general" ? state : "guardrails";
  return (
    <RepoSettingsView
      orgId={orgId}
      slug={slug}
      userRole={role === "viewer" ? "viewer" : "owner"}
      canManage={role !== "viewer"}
      activeTab={activeTab}
      chunkCount={14_325}
      repo={{
        id: repoId,
        isActive: true,
        ingestionStatus: "ready",
        aiIssueTriageEnabled: true,
        aiPrReviewEnabled: true,
        testCommand: "bun test",
        lintCommand: "bun run lint",
        updatedAt: previewClock,
      }}
      zones={sampleRows(state, (index) => ({
        id: `zone-${index}`,
        filePattern:
          state === "stress" ? `${longPath}/${index}/**` : `infra/production/${index}/**`,
        reason: "Production deployment configuration",
        createdAt: previewClock,
      }))}
      rule={
        state === "empty" ? null : { id: "blast-radius", maxFilesChanged: 12, maxLinesChanged: 500 }
      }
    />
  );
}

function metrics(state: string): RepoMetricPoint[] {
  if (state === "empty") return [];
  return Array.from({ length: state === "stress" ? 200 : 30 }, (_, index) => {
    const date = new Date(previewClock);
    date.setUTCDate(date.getUTCDate() - index);
    return {
      date: date.toISOString().slice(0, 10),
      aiApprovalRate: 70 + (index % 30),
      totalPrReviews: state === "stress" ? 123_456 + index : 42 + index,
      totalGuardrailViolations: 5 + (index % 5),
      criticalViolations: index % 3,
    };
  });
}

function AnalyticsFixture({ state }: Variant) {
  if (state === "loading")
    return (
      <Frame title="Repository Analytics" state={state}>
        {null}
      </Frame>
    );
  return (
    <Frame title="Repository Analytics" state="populated">
      <div
        className="min-w-0"
        data-preview-chart-count={state === "populated" || state === "stress" ? 3 : undefined}
      >
        <AnalyticsView {...scope} />
      </div>
    </Frame>
  );
}

function chatReads(state: string) {
  return {
    [`${api}/chat/sessions`]:
      state === "error"
        ? { body: {}, status: 503 }
        : {
            body: {
              sessions: sampleRows(state, (index) => ({
                id: index === 0 ? sessionId : `session-${index}`,
                title: state === "stress" && index === 0 ? longRepo : `Webhook review ${index + 1}`,
                updatedAt: previewClock,
              })),
            },
          },
  };
}

const states = [
  { state: "populated", label: "Populated" },
  { state: "loading", label: "Loading" },
  { state: "empty", label: "Empty" },
  { state: "error", label: "Error" },
  { state: "stress", label: "Long paths and 200 rows" },
];

function screen(
  id: string,
  title: string,
  path: string,
  View: ComponentType<Variant>,
  getReads?: (state: string) => Variant["reads"],
  extra: Variant[] = []
): Screen {
  return {
    id,
    title,
    wave: 1,
    variants: [
      ...states.map((variant) => ({
        ...variant,
        role: "owner",
        appHref: variant.state === "populated" ? base + path : undefined,
        reads: getReads?.(variant.state),
      })),
      ...extra,
    ],
    load: async () => ({ default: View }),
  };
}

/** Provides the repository subpage previews for registration in the shared gallery. */
export const wave1b3PreviewScreens: readonly Screen[] = [
  screen("repo-issues", "Issues", "/issues", IssuesFixture),
  screen("repo-issue", "Issue detail", `/issues/${issueId}`, IssueFixture, undefined, [
    { state: "populated", role: "viewer", label: "Viewer" },
  ]),
  screen("repo-chat", "Project Brain", "/chat", ChatFixture, chatReads),
  screen("repo-chat-session", "Saved chat", `/chat/${sessionId}`, SessionFixture, chatReads),
  screen("repo-ask", "Ask Project Brain", "/ask", AskFixture),
  screen("repo-code", "Code", "/code", CodeFixture, undefined, [
    { state: "binary", role: "owner", label: "Binary file" },
    { state: "empty-file", role: "owner", label: "Empty file" },
  ]),
  screen(
    "repo-dependencies",
    "Dependency findings",
    "/dependencies",
    DependenciesFixture,
    undefined,
    [{ state: "populated", role: "viewer", label: "Viewer" }]
  ),
  screen("repo-secrets", "Leaked secrets", "/secrets", SecretsFixture),
  screen(
    "repo-remediations",
    "Auto-remediation",
    "/remediations",
    RemediationsFixture,
    (state) => ({ [`${api}/remediations`]: { body: { tasks: remediationTasks(state) } } })
  ),
  screen(
    "repo-settings",
    "Repository settings",
    "/settings?tab=guardrails",
    SettingsFixture,
    undefined,
    [
      { state: "general", role: "owner", label: "General", appHref: `${base}/settings` },
      { state: "populated", role: "viewer", label: "Read-only guardrails" },
      {
        state: "model",
        role: "owner",
        label: "Model selection",
        appHref: `${base}/settings?tab=model`,
        reads: {
          [`${api}/model-config`]: {
            body: { configs: [{ provider: "openai", modelName: "gpt-4o", isDefault: true }] },
          },
          [`/api/orgs/${orgId}/byok`]: { body: { keys: [] } },
        },
      },
      {
        state: "danger",
        role: "owner",
        label: "Danger zone",
        appHref: `${base}/settings?tab=danger`,
      },
    ]
  ),
  screen("repo-analytics", "Repository analytics", "/analytics", AnalyticsFixture, (state) =>
    Object.fromEntries(
      [7, 30, 90].map((days) => [
        `${api}/metrics?days=${days}`,
        state === "error"
          ? { body: {}, status: 503 }
          : {
              body: { metrics: metrics(state).slice(0, days) },
              metricsReferenceDay: previewClock.slice(0, 10),
            } satisfies PreviewRelativeMetricRead,
      ])
    )
  ),
];
