import { describe, expect, it, spyOn } from "bun:test";
import { db } from "../src/db";
import { getPlanLimits, PLAN_LIMITS } from "../src/lib/billing/plans";
import {
  checkAndIncrementUsage,
  getOrgUsage,
  isBillingCycleExpired,
  syncActiveReposCount,
  decrementRepoUsage,
  UsageLimitExceededError,
  BILLING_CYCLE_DURATION_MS,
  MS_PER_DAY,
  getNextBillingCycleReset,
} from "../src/lib/billing/usage";

const testOrgId = "b1111111-1111-1111-1111-111111111111";

describe("Task 75: Usage Metering & Plan Configuration Logic", () => {
  describe("Plan Configuration (plans.ts)", () => {
    it("defines correct static quota limits for free tier", () => {
      expect(BILLING_CYCLE_DURATION_MS).toBe(30 * 24 * 60 * 60 * 1000);
      expect(PLAN_LIMITS.free).toEqual({
        maxRepos: 1,
        maxPrReviews: 10,
        maxChatQueries: 50,
      });
    });

    it("defines correct static quota limits for pro tier", () => {
      expect(PLAN_LIMITS.pro).toEqual({
        maxRepos: 100,
        maxPrReviews: 500,
        maxChatQueries: 2000,
      });
    });

    it("defines infinite quota limits for enterprise tier", () => {
      expect(PLAN_LIMITS.enterprise).toEqual({
        maxRepos: Number.POSITIVE_INFINITY,
        maxPrReviews: Number.POSITIVE_INFINITY,
        maxChatQueries: Number.POSITIVE_INFINITY,
      });
    });

    it("getPlanLimits defaults to free tier for null, undefined, or unknown plan strings", () => {
      expect(getPlanLimits(null)).toEqual(PLAN_LIMITS.free);
      expect(getPlanLimits(undefined)).toEqual(PLAN_LIMITS.free);
      expect(getPlanLimits("unknown_plan")).toEqual(PLAN_LIMITS.free);
      expect(getPlanLimits("")).toEqual(PLAN_LIMITS.free);
    });

    it("getPlanLimits is case-insensitive and trims whitespace", () => {
      expect(getPlanLimits(" PRO ")).toEqual(PLAN_LIMITS.pro);
      expect(getPlanLimits("Enterprise")).toEqual(PLAN_LIMITS.enterprise);
      expect(getPlanLimits("free")).toEqual(PLAN_LIMITS.free);
    });
  });

  describe("Billing Cycle Rollover (isBillingCycleExpired)", () => {
    it("returns false if billing cycle started less than 30 days ago", () => {
      const now = new Date("2026-08-22T12:00:00Z");
      const cycleStart = new Date("2026-08-10T12:00:00Z"); // 12 days ago
      expect(isBillingCycleExpired(cycleStart, now)).toBe(false);
    });

    it("returns true if billing cycle started exactly 30 days ago", () => {
      const now = new Date("2026-08-22T12:00:00Z");
      const cycleStart = new Date(now.getTime() - 30 * MS_PER_DAY);
      expect(isBillingCycleExpired(cycleStart, now)).toBe(true);
    });

    it("returns true if billing cycle started 40 days ago (> 30 days)", () => {
      const now = new Date("2026-08-22T12:00:00Z");
      const cycleStart = new Date(now.getTime() - 40 * MS_PER_DAY);
      expect(isBillingCycleExpired(cycleStart, now)).toBe(true);
    });

    it("handles invalid or corrupt dates by returning true (fail-safe reset)", () => {
      expect(isBillingCycleExpired("invalid-date-string" as any)).toBe(true);
    });
  });

  describe("Usage Enforcement Logic (checkAndIncrementUsage)", () => {
    it("successfully increments chat_queries from 0 to 1 when under limit on free plan", async () => {
      const mockUsageRow = {
        id: "usage-1",
        orgId: testOrgId,
        activeRepos: 0,
        monthlyPrReviews: 0,
        monthlyChatQueries: 0,
        billingCycleStart: new Date(),
      };

      let updatedState: any = null;

      const txSpy = spyOn(db, "transaction").mockImplementation(async (callback: any) => {
        const fakeTx = {
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ id: testOrgId, plan: "free" }]),
                for: () => Promise.resolve([mockUsageRow]),
              }),
            }),
          }),
          update: () => ({
            set: (values: any) => {
              updatedState = values;
              return {
                where: () => ({
                  returning: () =>
                    Promise.resolve([
                      {
                        ...mockUsageRow,
                        ...values,
                      },
                    ]),
                }),
              };
            },
          }),
        };
        return callback(fakeTx);
      });

      try {
        const result = await checkAndIncrementUsage(testOrgId, "chat_queries");
        expect(result.plan).toBe("free");
        expect(result.limits.maxChatQueries).toBe(50);
        expect(updatedState).toBeDefined();
        expect(updatedState.monthlyChatQueries).toBe(1);
        expect(updatedState.monthlyPrReviews).toBe(0);
      } finally {
        txSpy.mockRestore();
      }
    });

    it("successfully increments pr_reviews when under limit on free plan", async () => {
      const mockUsageRow = {
        id: "usage-1",
        orgId: testOrgId,
        activeRepos: 0,
        monthlyPrReviews: 5,
        monthlyChatQueries: 10,
        billingCycleStart: new Date(),
      };

      let updatedState: any = null;

      const txSpy = spyOn(db, "transaction").mockImplementation(async (callback: any) => {
        const fakeTx = {
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ id: testOrgId, plan: "free" }]),
                for: () => Promise.resolve([mockUsageRow]),
              }),
            }),
          }),
          update: () => ({
            set: (values: any) => {
              updatedState = values;
              return {
                where: () => ({
                  returning: () =>
                    Promise.resolve([
                      {
                        ...mockUsageRow,
                        ...values,
                      },
                    ]),
                }),
              };
            },
          }),
        };
        return callback(fakeTx);
      });

      try {
        const result = await checkAndIncrementUsage(testOrgId, "pr_reviews");
        expect(result.plan).toBe("free");
        expect(updatedState.monthlyPrReviews).toBe(6);
        expect(updatedState.monthlyChatQueries).toBe(10);
      } finally {
        txSpy.mockRestore();
      }
    });

    it("throws UsageLimitExceededError when monthly_chat_queries reaches limit (50 on free plan)", async () => {
      const mockUsageRow = {
        id: "usage-1",
        orgId: testOrgId,
        activeRepos: 1,
        monthlyPrReviews: 2,
        monthlyChatQueries: 50, // at limit
        billingCycleStart: new Date(), // active cycle
      };

      const txSpy = spyOn(db, "transaction").mockImplementation(async (callback: any) => {
        const fakeTx = {
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ id: testOrgId, plan: "free" }]),
                for: () => Promise.resolve([mockUsageRow]),
              }),
            }),
          }),
          update: () => ({
            set: () => ({
              where: () => ({
                returning: () => Promise.resolve([]),
              }),
            }),
          }),
        };
        return callback(fakeTx);
      });

      try {
        let caughtError: UsageLimitExceededError | null = null;
        try {
          await checkAndIncrementUsage(testOrgId, "chat_queries");
        } catch (err: any) {
          caughtError = err;
        }

        expect(caughtError).toBeInstanceOf(UsageLimitExceededError);
        expect(caughtError?.metric).toBe("chat_queries");
        expect(caughtError?.limit).toBe(50);
        expect(caughtError?.currentUsage).toBe(50);
        expect(caughtError?.plan).toBe("free");
        expect(caughtError?.message).toContain("Monthly chat query limit of 50 reached");
      } finally {
        txSpy.mockRestore();
      }
    });

    it("throws UsageLimitExceededError when monthly_pr_reviews reaches limit (10 on free plan)", async () => {
      const mockUsageRow = {
        id: "usage-1",
        orgId: testOrgId,
        activeRepos: 1,
        monthlyPrReviews: 10, // at limit
        monthlyChatQueries: 5,
        billingCycleStart: new Date(),
      };

      const txSpy = spyOn(db, "transaction").mockImplementation(async (callback: any) => {
        const fakeTx = {
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ id: testOrgId, plan: "free" }]),
                for: () => Promise.resolve([mockUsageRow]),
              }),
            }),
          }),
          update: () => ({
            set: () => ({
              where: () => ({
                returning: () => Promise.resolve([]),
              }),
            }),
          }),
        };
        return callback(fakeTx);
      });

      try {
        let caughtError: UsageLimitExceededError | null = null;
        try {
          await checkAndIncrementUsage(testOrgId, "pr_reviews");
        } catch (err: any) {
          caughtError = err;
        }

        expect(caughtError).toBeInstanceOf(UsageLimitExceededError);
        expect(caughtError?.metric).toBe("pr_reviews");
        expect(caughtError?.limit).toBe(10);
        expect(caughtError?.currentUsage).toBe(10);
      } finally {
        txSpy.mockRestore();
      }
    });

    it("The Monthly Reset Test: resets counters and succeeds when billing_cycle_start is > 30 days old even if counters were at max", async () => {
      const fortyDaysAgo = new Date(Date.now() - 40 * MS_PER_DAY);
      const mockUsageRow = {
        id: "usage-1",
        orgId: testOrgId,
        activeRepos: 1,
        monthlyPrReviews: 10,
        monthlyChatQueries: 50, // maxed out from last cycle
        billingCycleStart: fortyDaysAgo,
      };

      let updatedState: any = null;

      const txSpy = spyOn(db, "transaction").mockImplementation(async (callback: any) => {
        const fakeTx = {
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ id: testOrgId, plan: "free" }]),
                for: () => Promise.resolve([mockUsageRow]),
              }),
            }),
          }),
          update: () => ({
            set: (values: any) => {
              updatedState = values;
              return {
                where: () => ({
                  returning: () =>
                    Promise.resolve([
                      {
                        ...mockUsageRow,
                        ...values,
                      },
                    ]),
                }),
              };
            },
          }),
        };
        return callback(fakeTx);
      });

      try {
        const result = await checkAndIncrementUsage(testOrgId, "chat_queries");

        expect(result.plan).toBe("free");
        expect(updatedState).toBeDefined();
        // Counter reset to 0 and incremented to 1
        expect(updatedState.monthlyChatQueries).toBe(1);
        expect(updatedState.monthlyPrReviews).toBe(0);
        // Billing cycle reset to current date
        expect(updatedState.billingCycleStart.getTime()).toBeGreaterThan(fortyDaysAgo.getTime());
      } finally {
        txSpy.mockRestore();
      }
    });

    it("pro plan allows up to 2000 chat queries and 500 PR reviews", async () => {
      const mockUsageRow = {
        id: "usage-1",
        orgId: testOrgId,
        activeRepos: 5,
        monthlyPrReviews: 100,
        monthlyChatQueries: 1000,
        billingCycleStart: new Date(),
      };

      let updatedState: any = null;

      const txSpy = spyOn(db, "transaction").mockImplementation(async (callback: any) => {
        const fakeTx = {
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ id: testOrgId, plan: "pro" }]),
                for: () => Promise.resolve([mockUsageRow]),
              }),
            }),
          }),
          update: () => ({
            set: (values: any) => {
              updatedState = values;
              return {
                where: () => ({
                  returning: () =>
                    Promise.resolve([
                      {
                        ...mockUsageRow,
                        ...values,
                      },
                    ]),
                }),
              };
            },
          }),
        };
        return callback(fakeTx);
      });

      try {
        const result = await checkAndIncrementUsage(testOrgId, "chat_queries");
        expect(result.plan).toBe("pro");
        expect(result.limits.maxChatQueries).toBe(2000);
        expect(updatedState.monthlyChatQueries).toBe(1001);
      } finally {
        txSpy.mockRestore();
      }
    });

    it("fails open gracefully on transient database errors when failOpen is true", async () => {
      const txSpy = spyOn(db, "transaction").mockRejectedValue(new Error("Connection timeout"));

      try {
        const result = await checkAndIncrementUsage(testOrgId, "chat_queries", { failOpen: true });
        expect(result.failedOpen).toBe(true);
        expect(result.usage).toBeNull();
      } finally {
        txSpy.mockRestore();
      }
    });

    it("rethrows database error when failOpen is explicitly false", async () => {
      const txSpy = spyOn(db, "transaction").mockRejectedValue(new Error("Fatal DB Error"));

      try {
        let threw = false;
        try {
          await checkAndIncrementUsage(testOrgId, "chat_queries", { failOpen: false });
        } catch {
          threw = true;
        }
        expect(threw).toBe(true);
      } finally {
        txSpy.mockRestore();
      }
    });
  });

  describe("Org Usage Read & Sync Helpers", () => {
    it("getOrgUsage returns usage with expired cycle reset", async () => {
      const fortyDaysAgo = new Date(Date.now() - 40 * MS_PER_DAY);
      const mockUsageRow = {
        id: "usage-1",
        orgId: testOrgId,
        activeRepos: 1,
        monthlyPrReviews: 10,
        monthlyChatQueries: 50,
        billingCycleStart: fortyDaysAgo,
      };

      const selectSpy = spyOn(db, "select")
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: () => Promise.resolve([{ id: testOrgId, plan: "free" }]),
                }),
              }),
            }) as any
        )
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: () => Promise.resolve([mockUsageRow]),
                }),
              }),
            }) as any
        );

      try {
        const result = await getOrgUsage(testOrgId);
        expect(result.plan).toBe("free");
        expect(result.usage?.monthlyChatQueries).toBe(0);
        expect(result.usage?.monthlyPrReviews).toBe(0);
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("syncActiveReposCount upserts activeRepos count into org_usage", async () => {
      const insertSpy = spyOn(db, "insert").mockImplementation(
        () =>
          ({
            values: () => ({
              onConflictDoUpdate: () => ({
                returning: () => Promise.resolve([{ activeRepos: 3 }]),
              }),
            }),
          }) as any
      );

      try {
        const count = await syncActiveReposCount(testOrgId);
        expect(count).toBe(3);
      } finally {
        insertSpy.mockRestore();
      }
    });

    it("decrementRepoUsage safely decrements active_repos count", async () => {
      const updateSpy = spyOn(db, "update").mockImplementation(
        () =>
          ({
            set: () => ({
              where: () => ({
                returning: () => Promise.resolve([{ activeRepos: 0 }]),
              }),
            }),
          }) as any
      );

      try {
        await decrementRepoUsage(testOrgId);
        expect(updateSpy).toHaveBeenCalled();
      } finally {
        updateSpy.mockRestore();
      }
    });
  });
});

describe("getNextBillingCycleReset", () => {
  it("returns start + 30d when still inside first cycle", () => {
    const start = new Date("2026-10-01T00:00:00Z");
    const now = new Date("2026-10-15T00:00:00Z");
    expect(getNextBillingCycleReset(start, now).toISOString()).toBe("2026-10-31T00:00:00.000Z");
  });

  it("rolls forward across multiple expired cycles to a future instant", () => {
    const start = new Date("2026-01-01T00:00:00Z");
    const now = new Date("2026-07-15T00:00:00Z");
    const result = getNextBillingCycleReset(start, now);
    expect(result.getTime()).toBeGreaterThan(now.getTime());
    expect((result.getTime() - start.getTime()) % BILLING_CYCLE_DURATION_MS).toBe(0);
  });

  it("returns now for an invalid date input", () => {
    const now = new Date("2026-08-22T00:00:00Z");
    expect(getNextBillingCycleReset("not-a-date", now).toISOString()).toBe(now.toISOString());
  });
});
