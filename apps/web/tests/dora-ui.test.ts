import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { generateMetadata } from "../src/app/dashboard/[slug]/analytics/dora/page";
import { DoraKpis } from "../src/components/analytics/dora-kpis";
import { DoraCharts } from "../src/components/analytics/dora-charts";
import { RecentIncidentsTable } from "../src/components/analytics/recent-incidents-table";
import { DoraDashboardView } from "../src/components/analytics/dora-dashboard-view";
import type { DoraMetricSummary, DoraTimeSeriesPoint, DoraIncidentItem } from "../src/lib/dora";

const mockSummary: DoraMetricSummary = {
  startDate: "2026-08-01",
  endDate: "2026-08-30",
  days: 30,
  totalDeployments: 24,
  avgDailyDeployments: 0.8,
  dailyDeploymentFrequency: 0.8,
  medianLeadTimeMinutes: 45,
  changeFailureRate: 12.5,
  failedDeployments: 3,
  meanTimeToRecoveryMinutes: 35.5,
  totalIncidents: 3,
  resolvedIncidents: 3,
  activeIncidents: 0,
};

const mockTimeSeries: DoraTimeSeriesPoint[] = [
  {
    date: "2026-08-20",
    deployments: 2,
    failedDeployments: 0,
    changeFailureRate: 0,
    medianLeadTimeMinutes: 40,
    meanTimeToRecoveryMinutes: 0,
    totalIncidents: 0,
    resolvedIncidents: 0,
  },
  {
    date: "2026-08-21",
    deployments: 1,
    failedDeployments: 1,
    changeFailureRate: 100,
    medianLeadTimeMinutes: 50,
    meanTimeToRecoveryMinutes: 35.5,
    totalIncidents: 1,
    resolvedIncidents: 1,
  },
];

const mockIncidents: DoraIncidentItem[] = [
  {
    id: "inc-1",
    repoId: "repo-1",
    repoName: "acme-corp/api-gateway",
    title: "Database Lockup Outage",
    status: "resolved",
    severity: "sev1",
    causedByDeploymentId: "dep-1",
    createdAt: "2026-08-21T10:00:00.000Z",
    resolvedAt: "2026-08-21T10:35:30.000Z",
    durationMinutes: 35.5,
  },
  {
    id: "inc-2",
    repoId: "repo-2",
    repoName: "acme-corp/web-app",
    title: "High Latency in EU Region",
    status: "investigating",
    severity: "sev2",
    causedByDeploymentId: null,
    createdAt: "2026-08-22T14:00:00.000Z",
    resolvedAt: null,
    durationMinutes: null,
  },
];

describe("DORA Metrics Executive Dashboard UI Suite", () => {
  describe("DoraKpis Component", () => {
    it("renders all four DORA metrics side-by-side with accurate values", () => {
      const html = renderToString(React.createElement(DoraKpis, { summary: mockSummary }));

      expect(html).toContain('data-testid="dora-kpis"');
      expect(html).toContain("Deployment Frequency");
      expect(html).toContain("0.8/day");
      expect(html).toContain("Lead Time for Changes");
      expect(html).toContain("45 mins");
      expect(html).toContain("Change Failure Rate");
      expect(html).toContain("12.5%");
      expect(html).toContain("Mean Time to Recovery");
      expect(html).toContain("36 mins"); // rounded 35.5
      expect(html).toContain("Elite");
    });

    it("renders loading skeletons when isLoading is true", () => {
      const html = renderToString(
        React.createElement(DoraKpis, { summary: mockSummary, isLoading: true })
      );

      expect(html).toContain('data-testid="dora-kpis-loading"');
    });
  });

  describe("DoraCharts Component", () => {
    it("renders MTTR, CFR, and Lead Time chart containers", () => {
      const html = renderToString(
        React.createElement(DoraCharts, { timeSeries: mockTimeSeries, isLoading: false })
      );

      expect(html).toContain('data-testid="dora-charts"');
      expect(html).toContain('data-testid="chart-mttr"');
      expect(html).toContain("<figcaption");
      expect(html).toContain("resolved incidents");
      expect(html).toContain('role="status"');
      expect(html).toContain('data-testid="chart-cfr"');
      expect(html).toContain('data-testid="chart-lead-time"');
      expect(html).toContain("Mean Time to Recovery (MTTR)");
      expect(html).toContain("Change Failure Rate &amp; Deployments");
    });

    it("shows empty chart states for zero-filled days without any observations", () => {
      const emptyDay = {
        date: "2026-08-20",
        deployments: 0,
        failedDeployments: 0,
        changeFailureRate: 0,
        medianLeadTimeMinutes: null,
        meanTimeToRecoveryMinutes: 0,
        totalIncidents: 0,
        resolvedIncidents: 0,
      };
      const html = renderToString(React.createElement(DoraCharts, { timeSeries: [emptyDay] }));
      expect(html.match(/data-slot="empty-state"/g)).toHaveLength(3);
    });

    it("handles empty time series gracefully with empty states", () => {
      const html = renderToString(
        React.createElement(DoraCharts, { timeSeries: [], isLoading: false })
      );

      expect(html).toContain("No outage data recorded in this date range.");
      expect(html).toContain("No deployment data available in this date range.");
      expect(html).toContain("No PR lead time records found in this date range.");
    });
  });

  describe("RecentIncidentsTable Component", () => {
    it("renders incident titles, severity badges, and recovery times", () => {
      const html = renderToString(
        React.createElement(RecentIncidentsTable, { incidents: mockIncidents, isLoading: false })
      );

      expect(html).toContain('data-testid="recent-incidents-table"');
      expect(html).toContain("Database Lockup Outage");
      expect(html).toContain("SEV-1 Critical");
      expect(html).toContain("SEV-2 Major");
      expect(html).toContain("Resolved");
      expect(html).toContain("Investigating");
      expect(html).toContain("acme-corp/api-gateway");
      expect(html).toContain("Ongoing");
    });

    it("renders friendly empty state when zero incidents occurred", () => {
      const html = renderToString(
        React.createElement(RecentIncidentsTable, { incidents: [], isLoading: false })
      );

      expect(html).toContain('data-testid="no-incidents-state"');
      expect(html).toContain("No Incidents Recorded");
      expect(html).toContain("Zero production outages or degraded services were detected");
    });
  });

  describe("DoraDashboardView Component", () => {
    it("renders time range selector and all sub-views", () => {
      const html = renderToString(
        React.createElement(DoraDashboardView, {
          orgId: "org-1",
          orgSlug: "acme-corp",
          initialSummary: mockSummary,
          initialTimeSeries: mockTimeSeries,
          initialRecentIncidents: mockIncidents,
        })
      );

      expect(html).toContain('data-testid="dora-dashboard-view"');
      expect(html).toContain('data-testid="time-range-selector"');
      expect(html).toContain("7 Days");
      expect(html).toContain("30 Days");
      expect(html).toContain("90 Days");
      expect(html).toContain('data-testid="dora-kpis"');
      expect(html).toContain('data-testid="dora-charts"');
      expect(html).toContain('data-testid="recent-incidents-table"');
    });
  });

  describe("OrgDoraAnalyticsPage Server Component & Metadata", () => {
    it("generates correct metadata title for the organization", async () => {
      const meta = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp" }),
      });

      expect(meta.title).toBe("DORA Metrics | acme-corp | DevOrbyx");
    });
  });
});
