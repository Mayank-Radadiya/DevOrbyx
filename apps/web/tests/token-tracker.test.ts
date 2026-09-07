import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import {
  calculateTokenBudget,
  getCurrentBillingCycleStart,
  getOrgBudget,
  getOrgMonthlySpend,
  loadOrgTokenTrackerData,
  TokenTracker,
  TokenTrackerView,
} from "../src/components/analytics/token-tracker";
import { db, readDb } from "../src/db";
import { auth } from "../src/lib/auth";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

function makeChain(rows: unknown[]): Record<string, unknown> {
  const chain: Record<string, unknown> = {
    from: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    groupBy: () => chain,
    orderBy: () => chain,
    limit: async () => rows,
    then: (resolve: (value: unknown[]) => void, reject: (reason?: unknown) => void) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  return chain;
}

type MockDbClient = {
  select: (fields?: unknown) => Record<string, unknown>;
};
const dbMock = db as unknown as MockDbClient;
const readDbMock = readDb as unknown as MockDbClient;

const testOrgId = "a1111111-1111-1111-1111-111111111111";
const testUserId = "b1111111-1111-1111-1111-111111111111";

describe("Task 175: Token Tracker — Unit & Boundary Tests", () => {
  describe("The Progress Bar Boundary Test (Mandatory)", () => {
    it("spend of $99.99 / $100.00 asserts exactly 99.99% and triggers red/danger UI state", () => {
      const calc = calculateTokenBudget(99.99, 100.0);

      expect(calc.percentage).toBe(99.99);
      expect(calc.clampedPercentage).toBe(99.99);
      expect(calc.status).toBe("danger");
      expect(calc.isExceeded).toBe(false);
      expect(calc.formattedSpend).toBe("$99.99");
      expect(calc.formattedBudget).toBe("$100.00");

      const html = renderToString(
        React.createElement(TokenTrackerView, {
          currentSpend: 99.99,
          maxBudget: 100.0,
        })
      );

      // Verify spend and budget values
      expect(html).toContain("$99.99");
      expect(html).toContain("$100.00");
      expect(html).toContain("99.99%");

      // Verify red/danger UI state
      expect(html).toContain('data-status="danger"');
      expect(html).toContain("bg-rose-500");
      expect(html).toContain("width:99.99%");

      // Budget is not yet exceeded so warning banner is absent
      expect(html).not.toContain('data-testid="token-tracker-warning"');
    });

    it("spend of $150.00 / $100.00 caps progress bar at 100% and triggers pause warning banner", () => {
      const calc = calculateTokenBudget(150.0, 100.0);

      expect(calc.percentage).toBe(150);
      expect(calc.clampedPercentage).toBe(100);
      expect(calc.status).toBe("danger");
      expect(calc.isExceeded).toBe(true);
      expect(calc.formattedSpend).toBe("$150.00");
      expect(calc.formattedBudget).toBe("$100.00");

      const html = renderToString(
        React.createElement(TokenTrackerView, {
          currentSpend: 150.0,
          maxBudget: 100.0,
        })
      );

      // Verify clamped progress bar
      expect(html).toContain("width:100%");
      expect(html).toContain('data-status="danger"');

      // Verify pause warning banner
      expect(html).toContain('data-testid="token-tracker-warning"');
      expect(html).toContain("Monthly token budget exceeded");
      expect(html).toContain("Agent runs are currently paused");
    });
  });

  describe("Exhaustion Level Color Transitions", () => {
    it("green / normal state when spend < 50%", () => {
      const calc = calculateTokenBudget(25.0, 100.0);
      expect(calc.status).toBe("normal");
      expect(calc.percentage).toBe(25);

      const html = renderToString(
        React.createElement(TokenTrackerView, {
          currentSpend: 25.0,
          maxBudget: 100.0,
        })
      );
      expect(html).toContain('data-status="normal"');
      expect(html).toContain("bg-emerald-500");
    });

    it("yellow / warning state when 50% <= spend < 80%", () => {
      const calc50 = calculateTokenBudget(50.0, 100.0);
      expect(calc50.status).toBe("warning");

      const calc79 = calculateTokenBudget(79.9, 100.0);
      expect(calc79.status).toBe("warning");

      const html = renderToString(
        React.createElement(TokenTrackerView, {
          currentSpend: 65.0,
          maxBudget: 100.0,
        })
      );
      expect(html).toContain('data-status="warning"');
      expect(html).toContain("bg-amber-500");
    });

    it("red / danger state when spend >= 80%", () => {
      const calc80 = calculateTokenBudget(80.0, 100.0);
      expect(calc80.status).toBe("danger");

      const calc85 = calculateTokenBudget(85.0, 100.0);
      expect(calc85.status).toBe("danger");
    });

    it("triggers warning banner at exact budget equality ($100.00 / $100.00)", () => {
      const calc = calculateTokenBudget(100.0, 100.0);
      expect(calc.isExceeded).toBe(true);
      expect(calc.clampedPercentage).toBe(100);

      const html = renderToString(
        React.createElement(TokenTrackerView, {
          currentSpend: 100.0,
          maxBudget: 100.0,
        })
      );
      expect(html).toContain('data-testid="token-tracker-warning"');
    });
  });

  describe("Free Tier Zero Limits & Edge Cases", () => {
    it("gracefully handles division-by-zero with $0.00 budget and displays Unlimited / N/A state", () => {
      const calc = calculateTokenBudget(0, 0);

      expect(calc.percentage).toBe(0);
      expect(calc.clampedPercentage).toBe(0);
      expect(calc.status).toBe("unlimited");
      expect(calc.isUnlimited).toBe(true);
      expect(calc.isExceeded).toBe(false);
      expect(calc.formattedBudget).toBe("Unlimited");

      const html = renderToString(
        React.createElement(TokenTrackerView, {
          currentSpend: 0,
          maxBudget: 0,
        })
      );

      expect(html).toContain("Unlimited");
      expect(html).toContain("N/A");
      expect(html).toContain('data-testid="token-tracker-unlimited"');
      expect(html).not.toContain("NaN");
      expect(html).not.toContain("Infinity");
      expect(html).not.toContain('data-testid="token-tracker-warning"');
    });

    it("gracefully handles non-zero spend with $0.00 budget", () => {
      const calc = calculateTokenBudget(15.4, 0);

      expect(calc.percentage).toBe(0);
      expect(calc.clampedPercentage).toBe(0);
      expect(calc.isUnlimited).toBe(true);
      expect(calc.formattedSpend).toBe("$15.40");
      expect(calc.formattedBudget).toBe("Unlimited");
    });

    it("handles negative or invalid numbers safely", () => {
      const calc = calculateTokenBudget(-10, -50);
      expect(calc.currentSpend).toBe(0);
      expect(calc.maxBudget).toBe(0);
      expect(calc.isUnlimited).toBe(true);
    });
  });

  describe("Cost Visibility & Role Restrictions (Governance)", () => {
    it("renders the tracker when userRole is 'owner'", async () => {
      const element = await TokenTracker({
        userRole: "owner",
        currentSpend: 15.4,
        maxBudget: 50.0,
      });

      expect(element).not.toBeNull();
      const html = renderToString(element as React.ReactElement);
      expect(html).toContain('data-testid="token-tracker"');
      expect(html).toContain("$15.40");
      expect(html).toContain("$50.00");
    });

    it("returns null when userRole is 'maintainer'", async () => {
      const element = await TokenTracker({
        userRole: "maintainer",
        currentSpend: 15.4,
        maxBudget: 50.0,
      });

      expect(element).toBeNull();
    });

    it("returns null when userRole is 'viewer'", async () => {
      const element = await TokenTracker({
        userRole: "viewer",
        currentSpend: 15.4,
        maxBudget: 50.0,
      });

      expect(element).toBeNull();
    });

    it("returns null when userRole is 'contributor'", async () => {
      const element = await TokenTracker({
        userRole: "contributor",
        currentSpend: 15.4,
        maxBudget: 50.0,
      });

      expect(element).toBeNull();
    });
  });

  describe("Billing Cycle & Drizzle Queries", () => {
    let activeSpies: Array<{ mockRestore: () => void }> = [];

    afterEach(() => {
      activeSpies.forEach((s) => s.mockRestore());
      activeSpies = [];
    });

    it("getCurrentBillingCycleStart returns 1st day of the current calendar month at 00:00:00 UTC", () => {
      const start = getCurrentBillingCycleStart();
      const now = new Date();

      expect(start.getUTCDate()).toBe(1);
      expect(start.getUTCHours()).toBe(0);
      expect(start.getUTCMinutes()).toBe(0);
      expect(start.getUTCSeconds()).toBe(0);
      expect(start.getUTCFullYear()).toBe(now.getUTCFullYear());
      expect(start.getUTCMonth()).toBe(now.getUTCMonth());
    });

    it("getOrgMonthlySpend aggregates cost from runs joined with repos", async () => {
      const readDbSpy = spyOn(readDbMock, "select").mockImplementation(() =>
        makeChain([{ totalSpend: "42.500000" }])
      );
      activeSpies.push(readDbSpy);

      const spend = await getOrgMonthlySpend(testOrgId);
      expect(spend).toBe(42.5);
    });

    it("getOrgMonthlySpend returns 0 for invalid orgId", async () => {
      const spend = await getOrgMonthlySpend("invalid-uuid");
      expect(spend).toBe(0);
    });

    it("getOrgBudget maps tiers correctly using LiteLLM provisioning limits", async () => {
      expect(await getOrgBudget(testOrgId, "free")).toBe(0);
      expect(await getOrgBudget(testOrgId, "pro")).toBe(50);
      expect(await getOrgBudget(testOrgId, "enterprise")).toBe(500);
      expect(await getOrgBudget(testOrgId, "custom_zero")).toBe(0);
    });

    it("loadOrgTokenTrackerData fetches DB spend and plan for an organization", async () => {
      let selectCount = 0;
      const readDbSpy = spyOn(readDbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // getOrgMonthlySpend
          return makeChain([{ totalSpend: "25.000000" }]);
        }
        // getOrgBudget
        return makeChain([{ plan: "pro" }]);
      });
      activeSpies.push(readDbSpy);

      const { currentSpend, maxBudget } = await loadOrgTokenTrackerData(testOrgId);
      expect(currentSpend).toBe(25);
      expect(maxBudget).toBe(50);

      const element = React.createElement(TokenTracker, {
        userRole: "owner",
        currentSpend,
        maxBudget,
      });

      expect(element).not.toBeNull();
      const html = renderToString(element as React.ReactElement);
      expect(html).toContain("$25.00");
      expect(html).toContain("$50.00");
      expect(html).toContain("50%");
    });

    it("OrgAnalyticsPage includes TokenTracker for owner role", async () => {
      const OrgAnalyticsPage = (await import("../src/app/dashboard/[slug]/analytics/page")).default;

      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "owner@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const selectImpl = () => {
        selectCount++;
        if (selectCount === 1) {
          // 1. fetch org
          return makeChain([{ id: testOrgId, name: "Acme Corp", slug: "acme", plan: "pro" }]);
        }
        if (selectCount === 2) {
          // 2. membership -> owner
          return makeChain([{ role: "owner" }]);
        }
        if (selectCount === 3) {
          // 3. initial metric rows
          return makeChain([
            {
              date: new Date("2026-08-20T00:00:00Z"),
              totalPrReviews: 10,
              approvedPrs: 9,
              totalGuardrailViolations: 1,
              criticalViolations: 0,
            },
          ]);
        }
        if (selectCount === 4) {
          // 4. initial top repos
          return makeChain([
            {
              repoId: "repo-1",
              fullName: "acme/api",
              defaultBranch: "main",
              isActive: true,
              totalPrReviews: 10,
              approvedPrs: 9,
              totalGuardrailViolations: 1,
              criticalViolations: 0,
            },
          ]);
        }
        // 5. TokenTracker -> getOrgMonthlySpend
        return makeChain([{ totalSpend: "15.400000" }]);
      };

      const dbSpy = spyOn(dbMock, "select").mockImplementation(selectImpl);
      const readDbSpy = spyOn(readDbMock, "select").mockImplementation(selectImpl);
      activeSpies.push(dbSpy, readDbSpy);

      const element = await OrgAnalyticsPage({
        params: Promise.resolve({ slug: "acme" }),
      });
      const html = renderToString(element as React.ReactElement);

      expect(html).toContain('data-testid="token-tracker"');
      expect(html).toContain("$15.40");
      expect(html).toContain("$50.00");
    });
  });
});
