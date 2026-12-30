import { Suspense, type ComponentType, type ReactNode } from "react";
import { AnalyticsHeader } from "@/app/dashboard/[slug]/analytics/analytics-header";
import { AnalyticsLoading } from "@/app/dashboard/[slug]/analytics/analytics-loading";
import { ActivityView } from "@/components/activity/activity-view";
import { ActivitySkeleton } from "@/components/activity/activity-skeleton";
import { AnalyticsDashboardView } from "@/components/analytics/analytics-dashboard-view";
import { DoraDashboardView } from "@/components/analytics/dora-dashboard-view";
import { MetricStrip } from "@/components/analytics/metric-strip";
import { QualityDashboardView } from "@/components/analytics/quality-dashboard-view";
import { RoiDashboardView } from "@/components/analytics/roi-dashboard-view";
import { TokenTrackerView } from "@/components/analytics/token-tracker-view";
import { PageHeader } from "@/components/redesign/page-header";
import { SecurityStatsCards } from "@/components/security/stats-cards";
import { ViolationTable } from "@/components/security/violation-table";
import { TableSkeleton } from "@/components/settings/table-skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { buildAiActionsRequestUrl, type AiActionEntry } from "@/lib/activity";
import type { DoraMetricsResult } from "@/lib/dora";
import type { QualityMetricsResult } from "@/lib/quality";
import type { OrgRoiResult } from "@/lib/roi-analytics";
import type { RoiPrBreakdown } from "@/lib/roi/queries";
import { buildSecurityLogsRequestUrl, type GuardrailViolationLog } from "@/lib/security";
import { longPath, longRepo, longWorkspaceName, workspaceName, workspaceSlug } from "./fixture-data";
import type { PreviewSelection } from "./manifest";
import { previewClock, previewHref } from "./preview-url";

type Screen = PreviewSelection["screen"];
type Variant = PreviewSelection["variant"];
type Report = "overview" | "dora" | "quality" | "roi";

const orgId = workspaceSlug;
const orgSlug = workspaceSlug;
const workspace = `/dashboard/${orgSlug}`;
const api = `/api/orgs/${orgId}`;
const shortRepo = "orchard-lab/orchard-hooks";
const repoId = "preview-repo";
const guardrail = { id: "preview-rule", name: "Protected production configuration" };
const utcDay = new Date(previewClock);
utcDay.setUTCHours(0, 0, 0, 0);

function timestamp(hoursAgo: number) {
  return new Date(utcDay.getTime() - hoursAgo * 3_600_000).toISOString();
}

function day(daysAgo: number) {
  return timestamp(daysAgo * 24).slice(0, 10);
}

function organization(state: string) {
  return state === "stress" ? longWorkspaceName : workspaceName;
}

function repository(state: string, index: number) {
  return state === "stress" && index === 0 ? `orchard-lab/${longRepo}` : shortRepo;
}

function rows<T>(state: string, sample: (index: number) => T) {
  return Array.from({ length: state === "stress" ? 200 : state === "empty" ? 0 : 6 }, (_, i) => sample(i));
}

function repos(state: string) {
  return [{ id: repoId, fullName: repository(state, 0) }];
}

const unfiltered = { page: 1, repoId: "all" };
const activityRead = buildAiActionsRequestUrl(orgId, { ...unfiltered, actionType: "all" });
const securityRead = buildSecurityLogsRequestUrl(orgId, {
  ...unfiltered,
  severity: "all",
  guardrailId: "all",
});

function activityReads(state: string) {
  const actions = rows<AiActionEntry>(state, (i) => ({
    id: `activity-${i}`,
    repoId,
    repoName: repository(state, i),
    githubNumber: 140 + i,
    githubUrl: `https://github.com/${shortRepo}/${i % 2 === 0 ? "pull" : "issues"}/${140 + i}`,
    actionType: i % 2 === 0 ? "pr_review" : "issue_triage",
    summary: i % 2 === 0 ? "Reviewed retry handling for the webhook worker." : "Triaged an issue about retry timing.",
    status: i % 2 === 0 ? "approved" : "triaged",
    createdAt: timestamp(i * 2),
  }));
  return {
    [activityRead]: state === "error"
      ? { status: 503, body: {} }
      : { body: { actions, pagination: { total: actions.length, hasMore: false } } },
  };
}

function ActivityFixture({ state }: Variant) {
  if (state === "loading") {
    return (
      <Frame>
        <PageHeader title="AI activity feed" />
        <ActivitySkeleton />
      </Frame>
    );
  }
  return <ActivityView organization={organization(state)} orgId={orgId} orgSlug={orgSlug} repos={repos(state)} />;
}

const reports = {
  overview: { id: "workspace-analytics", path: "/analytics", title: "Organization analytics", subject: "Macro-level organizational analytics" },
  dora: { id: "workspace-dora", path: "/analytics/dora", title: "DORA metrics", subject: "DORA metrics" },
  quality: { id: "workspace-quality", path: "/analytics/quality", title: "Code quality and tech debt", subject: "Code quality and tech-debt analytics" },
  roi: { id: "workspace-roi", path: "/analytics/roi", title: "Execution ROI and budget health", subject: "ROI analytics" },
} as const;

function Frame({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full min-w-0 max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">{children}</div>;
}

function ReportFixture({
  state, role, report, description, plots = 0, children,
}: Variant & { report: Report; description: string; plots?: number; children: ReactNode }) {
  const config = reports[report];
  if (state === "loading") {
    return <Frame><AnalyticsLoading title={config.title} section={report} /></Frame>;
  }

  return (
    <Frame>
      <AnalyticsHeader
        section={report}
        slug={orgSlug}
        organization={organization(state)}
        title={config.title}
        description={state === "restricted" ? `${config.subject} are restricted to organization owners and maintainers.` : description}
        restricted={state === "restricted"}
      />
      {state === "error" ? (
        <Alert variant="destructive" className="flex flex-wrap items-center justify-between gap-3">
          <AlertDescription>Unable to load this report. Try again.</AlertDescription>
          <Button variant="outline" render={<a href={previewHref(config.id, "populated", role)} />}>Retry</Button>
        </Alert>
      ) : state !== "restricted" && (
        <div className="min-w-0 space-y-6" data-preview-chart-count={plots || undefined}>
          {children}
        </div>
      )}
    </Frame>
  );
}

function overviewData(state: string, days = 30) {
  const timeSeries = state === "empty" ? [] : Array.from({ length: days }, (_, i) => {
    const totalPrReviews = (state === "stress" ? 180_000 : 18) + i * 3;
    const approvedPrs = Math.floor(totalPrReviews * (0.8 + (i % 8) / 100));
    return {
      date: day(days - 1 - i),
      totalPrReviews,
      approvedPrs,
      aiApprovalRate: approvedPrs / totalPrReviews * 100,
      totalGuardrailViolations: i % 7,
      criticalViolations: i % 3,
    };
  });
  const totalPrReviews = timeSeries.reduce((total, point) => total + point.totalPrReviews, 0);
  const approvedPrs = timeSeries.reduce((total, point) => total + point.approvedPrs, 0);
  const summary = {
    days,
    totalPrReviews,
    approvedPrs,
    overallAiApprovalRate: totalPrReviews ? approvedPrs / totalPrReviews * 100 : 0,
    totalGuardrailViolations: timeSeries.reduce((total, point) => total + point.totalGuardrailViolations, 0),
    criticalViolations: timeSeries.reduce((total, point) => total + point.criticalViolations, 0),
  };
  const rankings = rows(state, (i) => ({
    ...summary,
    repoId: i === 0 ? repoId : `preview-repo-${i}`,
    repoName: `service-${i}`,
    fullName: i === 0 ? repository(state, i) : `orchard-lab/service-${i}`,
    aiApprovalRate: summary.overallAiApprovalRate,
  }));
  return { summary, timeSeries, mostActive: rankings, mostViolations: rankings };
}

function OverviewFixture(variant: Variant) {
  const data = overviewData(variant.state);
  return (
    <ReportFixture {...variant} report="overview" description="Review AI pull request activity, approvals, and security findings across your repositories.">
      <AnalyticsDashboardView
        orgId={orgId}
        orgSlug={orgSlug}
        initialSummary={data.summary}
        initialTimeSeries={data.timeSeries}
        initialMostActive={data.mostActive}
        initialMostViolations={data.mostViolations}
      />
      {variant.role === "owner" && (
        <TokenTrackerView currentSpend={variant.state === "stress" ? 123_456.789 : 38.12} maxBudget={50} />
      )}
    </ReportFixture>
  );
}

function doraData(state: string, days = 30): DoraMetricsResult {
  const empty = state === "empty";
  return {
    summary: {
      startDate: day(days - 1), endDate: day(0), days,
      totalDeployments: empty ? 0 : 84, avgDailyDeployments: empty ? 0 : 2.8,
      dailyDeploymentFrequency: empty ? 0 : 2.8, medianLeadTimeMinutes: empty ? null : 47,
      changeFailureRate: empty ? 0 : 4.8, failedDeployments: empty ? 0 : 4,
      meanTimeToRecoveryMinutes: empty ? 0 : 36, totalIncidents: empty ? 0 : 6,
      resolvedIncidents: empty ? 0 : 4, activeIncidents: empty ? 0 : 2,
    },
    timeSeries: empty ? [] : Array.from({ length: days }, (_, i) => ({
      date: day(days - 1 - i), deployments: 2 + i % 3, failedDeployments: i % 7 === 0 ? 1 : 0,
      changeFailureRate: i % 7 === 0 ? 25 : 0, medianLeadTimeMinutes: 30 + (i * 11) % 120,
      meanTimeToRecoveryMinutes: i % 3 === 0 ? 25 + i : 0,
      totalIncidents: i % 3 === 0 ? 1 : 0, resolvedIncidents: i % 3 === 0 ? 1 : 0,
    })),
    recentIncidents: rows(state, (i) => ({
      id: `incident-${i}`, repoId, repoName: repository(state, i), title: `Webhook delivery degraded #${i + 1}`,
      status: i % 3 === 0 ? "investigating" : "resolved", severity: i === 0 ? "sev1" : "sev2",
      causedByDeploymentId: null, createdAt: timestamp(i * 2 + 2),
      resolvedAt: i % 3 === 0 ? null : timestamp(i * 2 + 1), durationMinutes: i % 3 === 0 ? null : 60,
    })),
  };
}

function DoraFixture(variant: Variant) {
  const data = doraData(variant.state);
  return (
    <ReportFixture {...variant} report="dora" plots={data.timeSeries.length ? 3 : 0} description="Compare delivery frequency, lead time, change failures, and recovery across production.">
      <DoraDashboardView
        orgId={orgId}
        initialSummary={data.summary}
        initialTimeSeries={data.timeSeries}
        initialRecentIncidents={data.recentIncidents}
      />
    </ReportFixture>
  );
}

function qualityData(state: string): QualityMetricsResult {
  const scatter: QualityMetricsResult["scatter"] = rows(state, (i) => ({
    prNumber: 225 + i, sizeLines: i === 2 ? 2450 : 90 + (i * 31) % 350,
    reviewMinutes: 35 + (i * 13) % 110, isRevert: i % 5 === 0,
  }));
  return {
    summary: {
      totalPRs: scatter.length, avgPrSizeLines: scatter.length ? 215 : 0, medianPrSizeLines: scatter.length ? 170 : 0,
      avgReviewTimeMinutes: scatter.length ? 95 : null, churnRatePercent: scatter.length ? 5 : 0,
    },
    scatter,
  };
}

function QualityFixture(variant: Variant) {
  const data = qualityData(variant.state);
  return (
    <ReportFixture {...variant} report="quality" plots={data.scatter.length ? 1 : 0} description="Track pull request size, review turnaround, and reverts across your repositories.">
      <QualityDashboardView orgId={orgId} initialSummary={data.summary} initialScatter={data.scatter} />
    </ReportFixture>
  );
}

function RoiFixture(variant: Variant) {
  const { state } = variant;
  const empty = state === "empty";
  const partial = state === "partial-baseline";
  const saved = rows<RoiPrBreakdown["rows"][number]>(partial ? "empty" : state, (i) => ({
    prId: `pr-${i}`, repoName: repository(state, i), prNumber: 240 + i,
    title: `Handle webhook retry ${i + 1}`, difficulty: "medium",
    aiSeconds: 7_200, baselineSeconds: i % 4 === 0 ? null : 36_000,
    hoursSaved: i % 4 === 0 ? null : 8, costUsd: 2.4171, mergedAt: timestamp(i * 2),
    hasSufficientBaseline: i % 4 !== 0,
  }));
  const roi: OrgRoiResult = {
    orgId, days: 30, isEmpty: empty,
    breakdown: empty ? { total: 0, completed: 0, testFailed: 0, budgetPaused: 0 } : { total: 40, completed: 31, testFailed: 7, budgetPaused: 2 },
    hoursSaved: empty ? 0 : 77.5,
    // The API caps the percentage and floors the remaining amount at zero.
    budget: empty
      ? { spent: 0, cap: 100, remaining: 100, percentUsed: 0 }
      : { spent: 124.4171, cap: 100, remaining: 0, percentUsed: 100 },
    trend: empty ? [] : Array.from({ length: 30 }, (_, i) => ({
      date: day(29 - i), completed: i % 3, failed: i % 5 === 0 ? 1 : 0,
    })),
    recentFailures: empty ? [] : [{
      id: "run-1840", repoId, repoName: repository(state, 0), status: "paused_budget_exceeded", createdAt: timestamp(3),
    }],
  };
  const prBreakdown: RoiPrBreakdown = {
    orgId, rows: saved,
    avgCostPerPr: saved.length ? 2.4171 : 0, totalCost: saved.length * 2.4171,
    totalHoursSaved: saved.reduce((sum, row) => sum + (row.hoursSaved ?? 0), 0),
    weeklyTrend: empty || partial ? [] : [48, 96, 80, 104].map((hoursSaved, i) => ({
      week: day((utcDay.getUTCDay() + 6) % 7 + (3 - i) * 7), hoursSaved, count: hoursSaved / 8,
    })),
    hasSufficientData: !empty && !partial,
  };
  return (
    <ReportFixture {...variant} report="roi" plots={empty ? 0 : partial ? 1 : 2} description="Review successful executions, estimated engineering hours saved, and LLM spend over the last 30 days.">
      <RoiDashboardView roi={roi} prBreakdown={prBreakdown} orgSlug={orgSlug} />
    </ReportFixture>
  );
}

function securityLogs(state: string) {
  return rows<GuardrailViolationLog>(state, (i) => ({
    id: `violation-${i}`, orgId, repoId, repoName: repository(state, i),
    guardrailId: guardrail.id, guardrailName: guardrail.name,
    severity: i % 3 === 0 ? "critical" : i % 3 === 1 ? "warning" : "info",
    message: "This change touches a path protected by the production configuration policy.",
    filePath: state === "stress" ? longPath : "deploy/production/values.yml",
    prNumber: 142 + i, prUrl: `https://github.com/${shortRepo}/pull/${142 + i}`,
    createdAt: timestamp(i * 2), codeSnippet: "environment: production\nreview_required: false",
  }));
}

function securityReads(state: string) {
  const logs = securityLogs(state);
  return {
    [securityRead]: state === "error"
      ? { status: 503, body: {} }
      : { body: { logs, pagination: { total: logs.length, hasMore: false } } },
  };
}

function SecurityFixture({ state, role }: Variant) {
  const loading = state === "loading";
  const statsUnavailable = loading || state === "error";
  const logs = statsUnavailable ? [] : securityLogs(state);
  const canManageGuardrails = role === "owner" || role === "maintainer";
  return (
    <Frame>
      <div className="min-w-0 space-y-2">
        <p className="min-w-0 truncate text-caption text-text-muted" title={organization(state)}>{organization(state)}</p>
        <PageHeader
          title="Security Insights"
          description="Track guardrail violations and investigate the rules and repositories involved."
          action={canManageGuardrails && <Button variant="outline" render={<a href={`${workspace}/settings/guardrails`} />}>Manage Guardrails</Button>}
        />
      </div>
      {statsUnavailable ? (
        <div className="[&_[data-slot=skeleton]]:animate-none">
          {loading && (
            <p role="status" className="sr-only">
              Loading security insights
            </p>
          )}
          <MetricStrip
            columns="lg:grid-cols-[1fr_1fr_1.5fr]"
            loading={loading}
            metrics={[
              { label: "Total Violations (Last 30 Days)", value: "Unavailable" },
              { label: "Critical Violations", value: "Unavailable" },
              { label: "Top 3 Noisiest Repositories", value: "Unavailable" },
            ]}
          />
        </div>
      ) : (
        <SecurityStatsCards
          stats={{
            totalLast30Days: logs.length,
            criticalViolations: logs.filter((row) => row.severity === "critical").length,
            warningViolations: logs.filter((row) => row.severity === "warning").length,
            infoViolations: logs.filter((row) => row.severity === "info").length,
            topNoisyRepos: logs.length
              ? [{ repoId, repoName: repository(state, 0), count: logs.length }]
              : [],
          }}
        />
      )}
      <section className="min-w-0 space-y-4" aria-labelledby="fixture-violation-log">
        <h2 id="fixture-violation-log" className="text-section font-medium">Guardrail Violations Log</h2>
        {loading ? (
          <TableSkeleton columns={6} announce={false} />
        ) : (
          <Suspense fallback={<TableSkeleton columns={6} />}>
            <ViolationTable
              orgId={orgId}
              orgSlug={orgSlug}
              canManageGuardrails={canManageGuardrails}
              repos={repos(state)}
              guardrails={[guardrail]}
              initialLogs={logs}
              initialTotal={logs.length}
            />
          </Suspense>
        )}
      </section>
    </Frame>
  );
}

const scenarios = [
  { state: "populated", label: "Populated" },
  { state: "loading", label: "Loading" },
  { state: "empty", label: "Empty" },
  { state: "error", label: "Error" },
  { state: "stress", label: "Long names and 200 rows" },
];

function screen(
  id: string, title: string, path: string, View: ComponentType<Variant>,
  reads?: (state: string) => Variant["reads"],
  extras: Variant[] = [],
): Screen {
  return {
    id, title, wave: 2,
    variants: [
      ...scenarios.map((scenario) => ({
        ...scenario, role: "owner",
        appHref: scenario.state === "populated" ? workspace + path : undefined,
        reads: reads?.(scenario.state),
      })),
      ...extras,
    ],
    load: async (variant) => ({ default: View, reads: variant.reads }),
  };
}

function report(
  key: Report, View: ComponentType<Variant>, reads?: (state: string) => Variant["reads"], extras: Variant[] = [],
) {
  const { id, title, path } = reports[key];
  return screen(id, title, path, View, reads, [
    { state: "restricted", role: "viewer", label: "Restricted viewer", appHref: workspace + path },
    ...extras,
  ]);
}

/** Provides Wave 2A activity, analytics and security adapters for gallery registration. */
export const wave2a1PreviewScreens: readonly Screen[] = [
  screen("workspace-activity", "AI activity feed", "/activity", ActivityFixture, activityReads, [
    { state: "populated", role: "viewer", label: "Viewer", appHref: workspace + "/activity", reads: activityReads("populated") },
  ]),
  report("overview", OverviewFixture, (state) => Object.fromEntries([7, 30, 90].flatMap((days) => {
    const data = overviewData(state, days);
    return [
      [`${api}/metrics?days=${days}`, { body: data }],
      [`${api}/metrics/top-repos?days=${days}`, { body: { mostActive: data.mostActive, mostViolations: data.mostViolations } }],
    ];
  }))),
  report("dora", DoraFixture, (state) => Object.fromEntries([7, 30, 90].map((days) =>
    [`${api}/analytics/dora?days=${days}`, { body: doraData(state, days) }]
  ))),
  report("quality", QualityFixture, (state) => Object.fromEntries([7, 30, 90].flatMap((days) =>
    [false, true].map((bots) => [`${api}/analytics/quality?days=${days}&includeBots=${bots}`, { body: qualityData(state) }])
  ))),
  report("roi", RoiFixture, undefined, [{ state: "partial-baseline", role: "owner", label: "Waiting for a historical baseline" }]),
  screen("workspace-security", "Security Insights", "/security", SecurityFixture, securityReads, [
    { state: "restricted", role: "viewer", label: "Viewer without management controls", appHref: workspace + "/security", reads: securityReads("populated") },
  ]),
];
