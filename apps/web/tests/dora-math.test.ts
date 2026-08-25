import { describe, expect, it } from "bun:test";
import {
  calculateCFR,
  calculateMTTR,
  calculateLeadTimeMinutes,
  calculateIncidentDurationMinutes,
  calculateMedian,
} from "../src/lib/dora";

describe("DORA Metrics Pure Calculations", () => {
  describe("The CFR Math Test", () => {
    it("correctly calculates CFR as 10% for 1 failed deployment out of 10 total deployments", () => {
      // 10 deployments in the date range, and 2 incidents (only 1 of which has a caused_by_deployment_id)
      const totalDeployments = 10;
      const failedDeployments = 1;
      const cfr = calculateCFR(failedDeployments, totalDeployments);

      expect(cfr).toBe(10);
    });

    it("evaluates CFR to 0% when 0 deployments have failed", () => {
      const totalDeployments = 25;
      const failedDeployments = 0;
      const cfr = calculateCFR(failedDeployments, totalDeployments);

      expect(cfr).toBe(0);
    });

    it("evaluates CFR to 100% when all deployments have failed", () => {
      const totalDeployments = 5;
      const failedDeployments = 5;
      const cfr = calculateCFR(failedDeployments, totalDeployments);

      expect(cfr).toBe(100);
    });

    it("handles zero total deployments safely without NaN or DivisionByZero", () => {
      expect(calculateCFR(0, 0)).toBe(0);
      expect(calculateCFR(2, 0)).toBe(0);
    });

    it("formats percentage to two decimal places", () => {
      // 1 out of 3 = 33.33%
      expect(calculateCFR(1, 3)).toBe(33.33);
      // 1 out of 7 = 14.29%
      expect(calculateCFR(1, 7)).toBe(14.29);
    });
  });

  describe("MTTR Calculations", () => {
    it("calculates mean time to recovery in minutes across resolved incidents", () => {
      // 3 resolved incidents with durations of 30 mins, 60 mins, 45 mins -> avg = 45 mins
      const durations = [30, 60, 45];
      const mttr = calculateMTTR(durations);

      expect(mttr).toBe(45);
    });

    it("handles zero resolved incidents safely returning 0", () => {
      expect(calculateMTTR([])).toBe(0);
    });

    it("calculates exact incident duration in minutes from timestamps", () => {
      const start = new Date("2026-08-25T10:00:00Z");
      const resolved = new Date("2026-08-25T10:45:00Z");
      const duration = calculateIncidentDurationMinutes(start, resolved);

      expect(duration).toBe(45);
    });

    it("returns null duration for unresolved incidents", () => {
      const start = new Date("2026-08-25T10:00:00Z");
      expect(calculateIncidentDurationMinutes(start, null)).toBeNull();
      expect(calculateIncidentDurationMinutes(start, undefined)).toBeNull();
    });

    it("clamps negative duration to 0 if clock skew occurs", () => {
      const start = new Date("2026-08-25T10:30:00Z");
      const resolved = new Date("2026-08-25T10:20:00Z");
      expect(calculateIncidentDurationMinutes(start, resolved)).toBe(0);
    });
  });

  describe("Lead Time Calculations", () => {
    it("calculates PR lead time in minutes", () => {
      const createdAt = "2026-08-25T08:00:00Z";
      const mergedAt = "2026-08-25T09:30:00Z";
      expect(calculateLeadTimeMinutes(createdAt, mergedAt)).toBe(90);
    });

    it("clamps negative lead times to 0", () => {
      const createdAt = "2026-08-25T10:00:00Z";
      const mergedAt = "2026-08-25T09:00:00Z";
      expect(calculateLeadTimeMinutes(createdAt, mergedAt)).toBe(0);
    });
  });

  describe("Median Calculation", () => {
    it("calculates median for odd-length arrays", () => {
      expect(calculateMedian([10, 20, 30])).toBe(20);
      expect(calculateMedian([50, 10, 20, 90, 30])).toBe(30);
    });

    it("calculates median for even-length arrays", () => {
      expect(calculateMedian([10, 20, 30, 40])).toBe(25);
    });

    it("returns 0 for empty array", () => {
      expect(calculateMedian([])).toBe(0);
    });
  });
});
