import { describe, expect, it } from "bun:test";
import {
  OUTLIER_PR_SIZE_THRESHOLD_LINES,
  calculateQualityMetrics,
  type CodeMetricRow,
} from "../src/lib/quality";

function row(overrides: Partial<CodeMetricRow> = {}): CodeMetricRow {
  return {
    prNumber: 1,
    linesAdded: 100,
    linesDeleted: 0,
    reviewDurationMinutes: null,
    isRevert: false,
    ...overrides,
  };
}

describe("calculateQualityMetrics", () => {
  it("excludes outlier PRs from average size but keeps them in median", () => {
    const result = calculateQualityMetrics([
      row({ prNumber: 1, linesAdded: 50 }),
      row({ prNumber: 2, linesAdded: 100 }),
      row({ prNumber: 3, linesAdded: 150 }),
      row({ prNumber: 4, linesAdded: 200 }),
      row({ prNumber: 5, linesAdded: 85000 }),
    ]);
    expect(OUTLIER_PR_SIZE_THRESHOLD_LINES).toBe(2000);
    expect(result.summary.avgPrSizeLines).toBe(125);
    expect(result.summary.medianPrSizeLines).toBe(150);
  });

  it("counts PR size as additions plus deletions", () => {
    const result = calculateQualityMetrics([
      row({ linesAdded: 300, linesDeleted: 100, reviewDurationMinutes: 15 }),
    ]);
    expect(result.summary.avgPrSizeLines).toBe(400);
    expect(result.scatter[0]?.sizeLines).toBe(400);
  });

  it("excludes self-merged PRs (null review) from average review time", () => {
    const result = calculateQualityMetrics([
      row({ prNumber: 1, reviewDurationMinutes: 60 }),
      row({ prNumber: 2, reviewDurationMinutes: 120 }),
      row({ prNumber: 3, reviewDurationMinutes: null }),
    ]);
    expect(result.summary.avgReviewTimeMinutes).toBe(90);
    expect(result.summary.totalPRs).toBe(3);
  });

  it("returns null average review time when no PR was reviewed", () => {
    const result = calculateQualityMetrics([
      row({ reviewDurationMinutes: null }),
      row({ reviewDurationMinutes: null }),
    ]);
    expect(result.summary.avgReviewTimeMinutes).toBeNull();
  });

  it("computes churn rate as share of revert PRs", () => {
    const result = calculateQualityMetrics([
      row({ prNumber: 1, isRevert: true }),
      row({ prNumber: 2, isRevert: true }),
      row({ prNumber: 3 }),
      row({ prNumber: 4 }),
    ]);
    expect(result.summary.churnRatePercent).toBe(50);
  });

  it("returns zeroed summary and empty scatter for no data", () => {
    const result = calculateQualityMetrics([]);
    expect(result.summary.totalPRs).toBe(0);
    expect(result.summary.avgPrSizeLines).toBe(0);
    expect(result.summary.medianPrSizeLines).toBe(0);
    expect(result.summary.avgReviewTimeMinutes).toBeNull();
    expect(result.summary.churnRatePercent).toBe(0);
    expect(result.scatter).toEqual([]);
  });

  it("builds scatter points only for reviewed PRs", () => {
    const result = calculateQualityMetrics([
      row({ prNumber: 7, linesAdded: 40, linesDeleted: 10, reviewDurationMinutes: 30 }),
      row({ prNumber: 8, linesAdded: 500, reviewDurationMinutes: null }),
      row({ prNumber: 9, linesAdded: 20, reviewDurationMinutes: 45, isRevert: true }),
    ]);
    expect(result.scatter).toHaveLength(2);
    expect(result.scatter[0]).toEqual({
      prNumber: 7,
      sizeLines: 50,
      reviewMinutes: 30,
      isRevert: false,
    });
    expect(result.scatter[1]).toEqual({
      prNumber: 9,
      sizeLines: 20,
      reviewMinutes: 45,
      isRevert: true,
    });
  });
});
