import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { generateMetadata } from "../src/app/dashboard/[slug]/analytics/quality/page";
import { QualityKpis } from "../src/components/analytics/quality-kpis";
import { QualityCharts } from "../src/components/analytics/quality-charts";
import { QualityDashboardView } from "../src/components/analytics/quality-dashboard-view";
import type { QualityMetricsSummary, QualityScatterPoint } from "../src/lib/quality";

const mockSummary: QualityMetricsSummary = {
  totalPRs: 42,
  avgPrSizeLines: 125,
  medianPrSizeLines: 150,
  avgReviewTimeMinutes: 90,
  churnRatePercent: 4.8,
};

const mockScatter: QualityScatterPoint[] = [
  { prNumber: 101, sizeLines: 120, reviewMinutes: 45, isRevert: false },
  { prNumber: 102, sizeLines: 85000, reviewMinutes: 2880, isRevert: false },
  { prNumber: 103, sizeLines: 60, reviewMinutes: 20, isRevert: true },
];

describe("Code Quality Dashboard UI Suite", () => {
  describe("QualityKpis Component", () => {
    it("renders all KPI cards with accurate values", () => {
      const html = renderToString(React.createElement(QualityKpis, { summary: mockSummary }));

      expect(html).toContain('data-testid="quality-kpis"');
      expect(html).toContain("Merged PRs");
      expect(html).toContain("42");
      expect(html).toContain("Avg PR Size");
      expect(html).toContain("125 lines");
      expect(html).toContain("Median PR Size");
      expect(html).toContain("150 lines");
      expect(html).toContain("Avg Review Time");
      expect(html).toContain("1.5 hrs");
      expect(html).toContain("Churn Rate");
      expect(html).toContain("4.8%");
    });

    it("renders em dash when no PR was reviewed", () => {
      const html = renderToString(
        React.createElement(QualityKpis, {
          summary: { ...mockSummary, avgReviewTimeMinutes: null },
        })
      );
      expect(html).toContain("—");
    });

    it("renders loading skeletons when isLoading is true", () => {
      const html = renderToString(
        React.createElement(QualityKpis, { summary: mockSummary, isLoading: true })
      );

      expect(html).toContain('data-testid="quality-kpis-loading"');
    });
  });

  describe("QualityCharts Component", () => {
    it("renders scatter chart container", () => {
      const html = renderToString(
        React.createElement(QualityCharts, { scatter: mockScatter, isLoading: false })
      );

      expect(html).toContain('data-testid="quality-charts"');
      expect(html).toContain('data-testid="chart-size-vs-review"');
      expect(html).toContain("PR Size vs Review Time");
      expect(html).toContain("<figcaption");
      expect(html).toContain("reviewed PRs shown, including");
      expect(html).toContain('role="status"');
    });

    it("handles empty data gracefully with empty state", () => {
      const html = renderToString(React.createElement(QualityCharts, { scatter: [] }));

      expect(html).toContain("No reviewed PRs found in this date range.");
    });
  });

  describe("QualityDashboardView Component", () => {
    it("renders time range selector, bot toggle and sub-views", () => {
      const html = renderToString(
        React.createElement(QualityDashboardView, {
          orgId: "org-1",
          initialSummary: mockSummary,
          initialScatter: mockScatter,
        })
      );

      expect(html).toContain('data-testid="quality-dashboard-view"');
      expect(html).toContain('data-testid="time-range-selector"');
      expect(html).toContain("7 Days");
      expect(html).toContain("30 Days");
      expect(html).toContain("90 Days");
      expect(html).toContain('data-testid="bot-filter-toggle"');
      expect(html).toContain("Include bot PRs");
      expect(html).toContain('aria-pressed="false"');
      expect(html).toContain('aria-pressed="true"');
      expect(html).toContain('aria-label="Refresh code quality metrics"');
      expect(html).toContain('data-testid="quality-kpis"');
      expect(html).toContain('data-testid="quality-charts"');
    });
  });

  describe("OrgQualityAnalyticsPage Server Component & Metadata", () => {
    it("generates correct metadata title for the organization", async () => {
      const meta = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp" }),
      });

      expect(meta.title).toBe("Code Quality | acme-corp | DevOrbyx");
    });
  });
});
