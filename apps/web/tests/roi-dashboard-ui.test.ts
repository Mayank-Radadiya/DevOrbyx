import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { RoiMetricsGrid, ROI_METHODOLOGY_TEXT } from "../src/components/analytics/roi-metrics-grid";
import {
  UnderlyingDataTable,
  formatDurationShort,
} from "../src/components/analytics/underlying-data-table";
import { RoiRunsChart } from "../src/components/analytics/roi-runs-chart";
import { RoiTrendChart } from "../src/components/analytics/roi-trend-chart";
import { backfillWeeklyTrend, bucketWeekStart } from "../src/lib/roi/queries";
import type { RoiPrRow } from "../src/lib/roi/queries";

const MOCK_ROW: RoiPrRow = {
  prId: "pr-1",
  repoName: "acme/repo",
  prNumber: 42,
  title: "AI fix",
  difficulty: "medium",
  aiSeconds: 2 * 3600,
  baselineSeconds: 10 * 3600,
  hoursSaved: 8,
  costUsd: 1.25,
  mergedAt: "2026-08-05T12:00:00.000Z",
  hasSufficientBaseline: true,
};

describe("Task 198: ROI transparency render", () => {
  it("renders top-line hours saved and the underlying AI-vs-baseline row", () => {
    const metricsHtml = renderToString(
      React.createElement(RoiMetricsGrid, {
        totalHoursSaved: 8,
        avgCostPerPr: 1.25,
        mergedCount: 1,
      })
    );
    expect(metricsHtml).toContain("8 Hours Saved");
    expect(metricsHtml).toContain("Avg Cost per Merged PR");
    expect(ROI_METHODOLOGY_TEXT).toContain("historical median for issues of the same difficulty");

    const tableHtml = renderToString(
      React.createElement(UnderlyingDataTable, { rows: [MOCK_ROW] })
    );
    expect(tableHtml).toContain("AI Time (2h)");
    expect(tableHtml).toContain("Historical Median (10h)");
    expect(tableHtml).toContain("8h");
    expect(tableHtml).toContain('aria-label="Underlying data and methodology"');
    expect(tableHtml).toContain("historical median for issues of the same difficulty");
  });

  it("renders the weekly trend chart container", () => {
    const html = renderToString(
      React.createElement(RoiTrendChart, {
        trend: [
          { week: "2026-07-27", hoursSaved: 0, count: 0 },
          { week: "2026-08-03", hoursSaved: 8, count: 1 },
        ],
      })
    );
    expect(html).toContain('data-testid="roi-trend-chart"');
    expect(html).toContain("<figcaption");
    expect(html).toContain("hours saved across");
    expect(html).toContain('role="status"');
  });

  it("renders an empty state for runs and per-PR savings", () => {
    const runs = renderToString(React.createElement(RoiRunsChart, { trend: [] }));
    const savings = renderToString(React.createElement(RoiTrendChart, { trend: [] }));
    expect(runs).toContain('data-slot="empty-state"');
    expect(savings).toContain('data-slot="empty-state"');
    expect(runs).toContain("No runs in this time range.");
    expect(savings).toContain("No hours-saved trend yet.");
  });

  it("formats durations compactly", () => {
    expect(formatDurationShort(7200)).toBe("2h");
    expect(formatDurationShort(36000)).toBe("10h");
    expect(formatDurationShort(0)).toBe("0m");
  });

  it("buckets weeks on Monday UTC and backfills gaps", () => {
    expect(bucketWeekStart("2026-08-05T12:00:00.000Z")).toBe("2026-08-03");
    const filled = backfillWeeklyTrend(
      [{ week: bucketWeekStart(new Date().toISOString()), hoursSaved: 8, count: 1 }],
      3
    );
    expect(filled).toHaveLength(3);
    expect(filled[2].hoursSaved).toBe(8);
    expect(filled[0].hoursSaved).toBe(0);
  });
});
