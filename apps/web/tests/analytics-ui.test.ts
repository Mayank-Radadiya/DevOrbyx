import { afterEach, beforeEach, describe, expect, it, setSystemTime } from "bun:test";
import { readFileSync } from "node:fs";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { AnalyticsHeader } from "../src/app/dashboard/[slug]/analytics/analytics-header";
import AnalyticsRouteError from "../src/app/dashboard/[slug]/analytics/error";
import AnalyticsLayout from "../src/app/dashboard/[slug]/analytics/layout";
import OverviewLoading from "../src/app/dashboard/[slug]/analytics/loading";
import DoraLoading from "../src/app/dashboard/[slug]/analytics/dora/loading";
import QualityLoading from "../src/app/dashboard/[slug]/analytics/quality/loading";
import RoiLoading from "../src/app/dashboard/[slug]/analytics/roi/loading";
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

beforeEach(() => setSystemTime(new Date("2026-08-25T12:00:00Z")));
afterEach(() => setSystemTime());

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
    expect(filled.map((p) => p.date)).toEqual([
      "2026-08-22",
      "2026-08-23",
      "2026-08-24",
      "2026-08-25",
    ]);
    expect(filled[0]).toEqual(sample[0]);
    expect(filled[1]).toEqual({
      date: "2026-08-23",
      aiApprovalRate: 0,
      totalPrReviews: 0,
      totalGuardrailViolations: 0,
      criticalViolations: 0,
    });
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
    expect(html).toContain('data-testid="chart-approval-rate"');
    expect(html).toContain('data-testid="chart-review-volume"');
    expect(html).toContain('data-testid="chart-security-trend"');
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

describe("Workspace analytics shell", () => {
  const sections = [
    { key: "overview", title: "Organization analytics", path: "", loading: OverviewLoading },
    { key: "dora", title: "DORA metrics", path: "/dora", loading: DoraLoading },
    {
      key: "quality",
      title: "Code quality and tech debt",
      path: "/quality",
      loading: QualityLoading,
    },
    { key: "roi", title: "Execution ROI and budget health", path: "/roi", loading: RoiLoading },
  ] as const;

  it.each([...sections])(
    "inherits the main landmark and marks the $key route active",
    (section) => {
      const html = renderToString(
        React.createElement(AnalyticsLayout, {
          children: React.createElement(AnalyticsHeader, {
            section: section.key,
            title: section.title,
            description: "Explore metrics",
            slug: "acme",
            organization: "Acme",
          }),
        })
      );
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html).not.toMatch(/<main\b|role="main"/);
      expect(html).toContain('aria-label="Analytics"');
      expect(html).toContain(`href="/dashboard/acme/analytics${section.path}" aria-current="page"`);
      expect(html).toContain("focus-visible:outline-ring");
      expect(html).toContain("flex-wrap");
    }
  );

  it.each([...sections])("reserves static chart space during $key loading", (section) => {
    const html = renderToString(React.createElement(section.loading));
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).not.toMatch(/<main\b|role="main"/);
    expect(html).toContain('role="status"');
    expect(html).toContain("[&amp;_[data-slot=skeleton]]:animate-none");
    expect(html).not.toContain("animate-shimmer");
    const chartSize = section.key === "overview" ? "h-60" : section.key === "roi" ? "h-48" : "h-64";
    expect(html).toContain(chartSize);
  });

  it("announces the route error with a keyboard-accessible retry", () => {
    const html = renderToString(React.createElement(AnalyticsRouteError, { retry: () => {} }));
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).not.toMatch(/<main\b|role="main"/);
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-slot="button"');
    expect(html).toContain(">Try again</button>");
    expect(html).toContain("focus-visible:ring-ring");
  });
});

describe("Deferred analytics charts", () => {
  it.each([
    ["dora-charts.tsx", ["dora-chart-plots"]],
    ["quality-charts.tsx", ["quality-chart-plot"]],
    ["roi-runs-chart.tsx", ["roi-runs-chart-plot"]],
    ["roi-trend-chart.tsx", ["roi-trend-chart-plot"]],
    ["approval-rate-chart.tsx", ["approval-rate-chart-plot"]],
    ["review-volume-chart.tsx", ["review-volume-chart-plot"]],
    ["security-trend-chart.tsx", ["security-trend-chart-plot"]],
    ["../settings/cost-series-chart.tsx", ["cost-series-chart-plot"]],
  ] as const)("keeps %s as a client-only dynamic wrapper", (file, plots) => {
    const source = readFileSync(
      new URL(`../src/components/analytics/${file}`, import.meta.url),
      "utf8"
    );
    expect(source).not.toContain('from "recharts"');
    for (const plot of plots) {
      expect(source).not.toContain(`from "./${plot}"`);
      expect(source).toContain(`import("./${plot}")`);
    }
    const count = file === "dora-charts.tsx" ? 3 : 1;
    expect(source.match(/dynamic\(/g)).toHaveLength(count);
    expect(source.match(/ssr: false/g)).toHaveLength(count);
    expect(source.match(/loading: ChartLoading/g)).toHaveLength(count);
  });
});

function luminance(hex: string) {
  const channels = hex.match(/[a-f\d]{2}/gi) ?? [];
  expect(channels).toHaveLength(3);
  const weights = [0.2126, 0.7152, 0.0722];
  return channels.reduce((total, channel, index) => {
    const srgb = Number.parseInt(channel, 16) / 255;
    const linear = srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    return total + linear * weights[index];
  }, 0);
}

describe("Analytics token contrast", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

  it.each([":root", ".dark"])("meets text and interactive contrast in %s", (selector) => {
    const palette = css.split(`${selector} {`)[1]?.split("}")[0] ?? "";
    const token = (name: string) =>
      palette.match(new RegExp(`--${name}: #(\\p{ASCII_Hex_Digit}{6});`, "u"))?.[1] ?? "";
    const contrast = (first: string, second: string) => {
      const a = luminance(token(first));
      const b = luminance(token(second));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };

    for (const background of ["bg", "surface"]) {
      for (const text of ["text", "text-muted", "accent", "success", "warning", "danger"]) {
        // Series and focus rings use the same tokens at full opacity.
        expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast("border-control", background)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast("on-accent", "accent")).toBeGreaterThanOrEqual(4.5);
  });
});
