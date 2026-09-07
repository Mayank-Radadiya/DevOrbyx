import { describe, expect, it } from "bun:test";
import {
  calculateDevHoursSaved,
  calculateMedianSeconds,
  calculateTimeToResolutionSeconds,
  computeRoiMetric,
} from "../src/lib/roi/calculator";

describe("ROI calculator (Task 197)", () => {
  it("computes time-to-resolution from issue creation to PR merge", () => {
    const created = new Date("2026-08-01T10:00:00.000Z");
    const merged = new Date("2026-08-01T12:00:00.000Z");
    expect(calculateTimeToResolutionSeconds(created, merged)).toBe(7200);
  });

  it("computes 8 dev hours saved for a 2h AI run against a 10h baseline", () => {
    // Suggested ROI Math Test: mock AI run = 2h, mocked historical median = 10h.
    const aiSeconds = 2 * 3600;
    const baselineSeconds = 10 * 3600;
    expect(calculateDevHoursSaved(aiSeconds, baselineSeconds)).toBe(8);
  });

  it("returns null baseline savings when historical data is insufficient", () => {
    expect(calculateDevHoursSaved(7200, null)).toBeNull();
    const metric = computeRoiMetric({
      issueCreatedAt: new Date("2026-08-01T10:00:00.000Z"),
      prMergedAt: new Date("2026-08-01T12:00:00.000Z"),
      historicalBaselineSeconds: null,
      costUsd: 0.5,
    });
    expect(metric.historicalBaselineSeconds).toBeNull();
    expect(metric.devHoursSaved).toBeNull();
    expect(metric.hasSufficientBaseline).toBe(false);
  });

  it("clamps negative savings to 0 when AI is slower than baseline", () => {
    expect(calculateDevHoursSaved(12 * 3600, 10 * 3600)).toBe(0);
  });

  it("computes median resolution seconds, null on empty cohort", () => {
    expect(calculateMedianSeconds([3600, 7200, 36000])).toBe(7200);
    expect(calculateMedianSeconds([3600, 7200])).toBe(5400);
    expect(calculateMedianSeconds([])).toBeNull();
  });

  it("bundles time-to-resolution, baseline, savings, and cost", () => {
    const metric = computeRoiMetric({
      issueCreatedAt: new Date("2026-08-01T10:00:00.000Z"),
      prMergedAt: new Date("2026-08-01T12:00:00.000Z"),
      historicalBaselineSeconds: 10 * 3600,
      costUsd: 1.25,
    });
    expect(metric.timeToResolutionSeconds).toBe(7200);
    expect(metric.historicalBaselineSeconds).toBe(36000);
    expect(metric.devHoursSaved).toBe(8);
    expect(metric.costUsd).toBe(1.25);
    expect(metric.hasSufficientBaseline).toBe(true);
  });
});
