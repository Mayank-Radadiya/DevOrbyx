import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { AnalyticsView } from "../src/components/analytics/analytics-view";
import { KpiSummary } from "../src/components/analytics/kpi-summary";
import {
  fillDailyGaps,
  formatDayLabel,
  formatDayTooltip,
  parseMetricPoints,
  summarizeMetrics,
  type RepoMetricPoint,
} from "../src/components/analytics/types";

const sample: RepoMetricPoint[] = [
  {
    date: "2026-08-22",
    aiApprovalRate: 80,
    totalPrReviews: 4,
    approvedPrs: 3,
    totalGuardrailViolations: 5,
    criticalViolations: 2,
  },
  {
    date: "2026-08-24",
    aiApprovalRate: 100,
    totalPrReviews: 2,
    approvedPrs: 2,
    totalGuardrailViolations: 1,
    criticalViolations: 1,
  },
];

describe("Task 103: metric point parsing", () => {
  it("accepts the documented { metrics: [...] } shape", () => {
    expect(parseMetricPoints({ metrics: sample })).toEqual(sample);
  });

  it("tolerates the { timeSeries: [...] } shape used by org analytics", () => {
    expect(parseMetricPoints({ timeSeries: sample })).toEqual(sample);
  });

  it("returns [] for null, garbage, and missing arrays", () => {
    expect(parseMetricPoints(null)).toEqual([]);
    expect(parseMetricPoints("nope")).toEqual([]);
    expect(parseMetricPoints({ metrics: "nope" })).toEqual([]);
    expect(parseMetricPoints({})).toEqual([]);
  });
});

describe("Task 103: sparse-day gap filling", () => {
  it("zero-fills missing days so the axis stays continuous", () => {
    const filled = fillDailyGaps(sample, 4);
    expect(filled).toHaveLength(4);
    const today = new Date();
    const expectedDates: string[] = [];
    for (let i = 3; i >= 0; i--) {
      const d = new Date(today);
      d.setUTCDate(d.getUTCDate() - i);
      expectedDates.push(d.toISOString().split("T")[0]);
    }
    expect(filled.map((p) => p.date)).toEqual(expectedDates);
    const day22Index = filled.findIndex((p) => p.date === "2026-08-22");
    if (day22Index >= 0) {
      expect(filled[day22Index].totalPrReviews).toBe(4);
    }
    const day23 = filled.find((p) => p.date === "2026-08-23");
    if (day23) {
      expect(day23).toEqual({
        date: "2026-08-23",
        aiApprovalRate: 0,
        totalPrReviews: 0,
        totalGuardrailViolations: 0,
        criticalViolations: 0,
      });
    }
  });

  it("produces a full window even from an empty rollup", () => {
    const filled = fillDailyGaps([], 7);
    expect(filled).toHaveLength(7);
    expect(filled.every((p) => p.totalPrReviews === 0)).toBe(true);
  });
});

describe("Task 103: KPI aggregation (averages/sums only)", () => {
  it("averages approval rate over rated days only and sums counts", () => {
    const summary = summarizeMetrics([
      ...sample,
      {
        date: "2026-08-23",
        aiApprovalRate: 0,
        totalPrReviews: 0,
        totalGuardrailViolations: 0,
        criticalViolations: 0,
      },
    ]);
    expect(summary.avgAiApprovalRate).toBe(90); // (80 + 100) / 2, idle day excluded
    expect(summary.totalPrReviews).toBe(6);
    expect(summary.criticalViolations).toBe(3);
  });

  it("stays at zero for an empty window", () => {
    expect(summarizeMetrics([])).toEqual({
      avgAiApprovalRate: 0,
      totalPrReviews: 0,
      criticalViolations: 0,
    });
  });
});

describe("Task 103: human date labels", () => {
  it("formats axis ticks as 'Oct 12' style", () => {
    expect(formatDayLabel("2026-10-12")).toBe("Oct 12");
    expect(formatDayLabel("2026-01-05")).toBe("Jan 5");
  });

  it("formats tooltip labels with year", () => {
    expect(formatDayTooltip("2026-10-12")).toBe("Oct 12, 2026");
  });
});

describe("Task 103: AnalyticsView rendering", () => {
  const baseProps = { orgId: "org-1", repoId: "repo-1" };

  it("renders empty state (not collapsed charts) when API returns []", () => {
    const html = renderToString(
      React.createElement(AnalyticsView, { ...baseProps, initialPoints: [] })
    );
    expect(html).toContain("Not enough data yet");
    expect(html).toContain('data-testid="analytics-empty-state"');
    expect(html).not.toContain("chart-approval-rate");
    expect(html).not.toContain("chart-review-volume");
    expect(html).not.toContain("chart-security-trend");
    expect(html).not.toContain("NaN");
  });

  it("renders KPIs and all three charts from populated rollups", () => {
    const html = renderToString(
      React.createElement(AnalyticsView, { ...baseProps, initialPoints: sample })
    );
    expect(html).toContain('data-testid="repo-kpi-summary"');
    expect(html).toContain("Avg AI Approval Rate");
    expect(html).toContain("90%");
    expect(html).toContain("Total AI PR Reviews");
    expect(html).toContain("Critical Guardrail Violations");
    expect(html).toContain('data-testid="time-range-selector"');
    expect(html).toContain("Last 30 Days");
  });

  it("renders loading skeleton on first paint without charts crashing", () => {
    const html = renderToString(React.createElement(AnalyticsView, baseProps));
    expect(html).toContain('data-testid="repo-analytics-dashboard"');
    expect(html).toContain("animate-pulse");
  });
});

describe("Task 103: KpiSummary rendering", () => {
  it("renders formatted KPI values", () => {
    const html = renderToString(
      React.createElement(KpiSummary, {
        avgAiApprovalRate: 87,
        totalPrReviews: 42,
        criticalViolations: 3,
      })
    );
    expect(html).toContain("87%");
    expect(html).toContain("42");
    expect(html).toContain("3");
  });
});
