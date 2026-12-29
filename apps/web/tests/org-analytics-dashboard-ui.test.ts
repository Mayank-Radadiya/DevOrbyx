import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { auth } from "../src/lib/auth";
import { db, readDb } from "../src/db";
import OrgAnalyticsPage, { generateMetadata } from "../src/app/dashboard/[slug]/analytics/page";
import { OrgKpis } from "../src/components/analytics/org-kpis";
import { MacroCharts } from "../src/components/analytics/macro-charts";
import { OrgLeaderboards } from "../src/components/analytics/org-leaderboards";
import { AnalyticsDashboardView } from "../src/components/analytics/analytics-dashboard-view";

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

const testUserId = "u1111111-1111-1111-1111-111111111111";
const testOrgId = "o1111111-1111-1111-1111-111111111111";

describe("Task 104: Organization Analytics Dashboard UI", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("OrgKpis Component", () => {
    it("renders total PR reviews, weighted AI approval rate, and guardrail violations", () => {
      const summary = {
        days: 30,
        totalPrReviews: 102,
        approvedPrs: 90,
        overallAiApprovalRate: 88.24,
        totalGuardrailViolations: 14,
        criticalViolations: 2,
      };

      const html = renderToString(React.createElement(OrgKpis, { summary }));

      expect(html).toContain('data-testid="org-kpis-grid"');
      expect(html).toContain("102");
      expect(html).toContain("90");
      expect(html).toContain("88.2%");
      expect(html).toContain("14");
      expect(html).toContain("2 Critical");
      expect(html).toContain("Optimal");
    });

    it("displays loading skeletons when isLoading is true", () => {
      const summary = {
        days: 30,
        totalPrReviews: 0,
        approvedPrs: 0,
        overallAiApprovalRate: 0,
        totalGuardrailViolations: 0,
        criticalViolations: 0,
      };

      const html = renderToString(React.createElement(OrgKpis, { summary, isLoading: true }));

      expect(html).toContain("animate-pulse");
    });
  });

  describe("MacroCharts Component", () => {
    it("renders charts with SVG visualization and data metrics", () => {
      const timeSeries = [
        {
          date: "2026-08-20",
          totalPrReviews: 50,
          approvedPrs: 45,
          aiApprovalRate: 90.0,
          totalGuardrailViolations: 5,
          criticalViolations: 1,
        },
        {
          date: "2026-08-21",
          totalPrReviews: 52,
          approvedPrs: 45,
          aiApprovalRate: 86.5,
          totalGuardrailViolations: 9,
          criticalViolations: 1,
        },
      ];

      const html = renderToString(React.createElement(MacroCharts, { timeSeries }));

      expect(html).toContain('data-testid="macro-charts"');
      expect(html).toContain('data-testid="chart-pr-reviews"');
      expect(html).toContain('data-testid="chart-approval-rate"');
      expect(html).toContain('data-testid="chart-guardrail-violations"');
      expect(html).toContain("<svg");
      expect(html).toContain("80%");
      expect(html).toContain("2026-08-21");
    });

    it("renders empty state placeholder when timeSeries is empty", () => {
      const html = renderToString(React.createElement(MacroCharts, { timeSeries: [] }));

      expect(html).toContain("No review history in this time range.");
      expect(html).toContain("No approval data in this time range.");
      expect(html).toContain("No guardrail violations recorded in this time range.");
    });
  });

  describe("OrgLeaderboards Component", () => {
    it("renders most active and high security risk tables with working links", () => {
      const mostActive = [
        {
          repoId: "repo-alpha",
          repoName: "backend",
          fullName: "acme/backend",
          totalPrReviews: 300,
          approvedPrs: 280,
          aiApprovalRate: 93.33,
          totalGuardrailViolations: 4,
          criticalViolations: 0,
        },
      ];

      const mostViolations = [
        {
          repoId: "repo-beta",
          repoName: "legacy-core",
          fullName: "acme/legacy-core",
          criticalViolations: 8,
          totalGuardrailViolations: 25,
          totalPrReviews: 80,
          aiApprovalRate: 60.0,
        },
      ];

      const html = renderToString(
        React.createElement(OrgLeaderboards, {
          orgSlug: "acme",
          mostActive,
          mostViolations,
        })
      );

      expect(html).toContain('data-testid="org-leaderboards"');
      expect(html).toContain('data-testid="leaderboard-most-active"');
      expect(html).toContain('data-testid="leaderboard-most-violations"');

      // Check repository links
      expect(html).toContain('href="/dashboard/acme/repos/repo-alpha"');
      expect(html).toContain('href="/dashboard/acme/repos/repo-beta/settings/guardrails"');

      // Check data values
      expect(html).toContain("acme/backend");
      expect(html).toContain("300");
      expect(html).toContain("93.3%");
      expect(html).toContain("acme/legacy-core");
      expect(html).toContain("8");
    });

    it("renders empty states when there is no activity or violations", () => {
      const html = renderToString(
        React.createElement(OrgLeaderboards, {
          orgSlug: "acme",
          mostActive: [],
          mostViolations: [],
        })
      );

      expect(html).toContain("No repository activity recorded for this period.");
      expect(html).toContain("No guardrail violations recorded across any repository.");
    });
  });

  describe("AnalyticsDashboardView Component", () => {
    it("renders time range filter buttons for 7 Days, 30 Days, and 90 Days", () => {
      const html = renderToString(
        React.createElement(AnalyticsDashboardView, {
          orgId: testOrgId,
          orgSlug: "acme",
        })
      );

      expect(html).toContain('data-testid="time-range-selector"');
      expect(html).toContain('data-testid="time-range-btn-7"');
      expect(html).toContain('data-testid="time-range-btn-30"');
      expect(html).toContain('data-testid="time-range-btn-90"');
      expect(html).toContain("7 Days");
      expect(html).toContain("30 Days");
      expect(html).toContain("90 Days");
    });
  });

  describe("Server Page (/dashboard/[slug]/analytics/page.tsx)", () => {
    it("generates correct page metadata", async () => {
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug: "acme" }),
      });
      expect(metadata.title).toBe("Analytics | acme | DevOrbyx");
    });

    it("redirects unauthenticated callers to /sign-in", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await OrgAnalyticsPage({ params: Promise.resolve({ slug: "acme" }) });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/sign-in?callbackUrl=/dashboard/acme/analytics");
    });

    it("renders restricted view for unauthorized viewers", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "viewer@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      let selectCallCount = 0;
      const selectImpl = () => {
        selectCallCount++;
        if (selectCallCount === 1) {
          return makeChain([{ id: testOrgId, name: "Acme", slug: "acme" }]);
        }
        // membership role -> viewer
        return makeChain([{ role: "viewer" }]);
      };
      const dbSpy = spyOn(dbMock, "select").mockImplementation(selectImpl);
      const readDbSpy = spyOn(readDbMock, "select").mockImplementation(selectImpl);
      activeSpies.push(dbSpy, readDbSpy);

      const element = await OrgAnalyticsPage({
        params: Promise.resolve({ slug: "acme" }),
      });
      const html = renderToString(element as React.ReactElement);

      expect(html).toContain("restricted to organization owners and maintainers");
    });

    it("renders full analytics dashboard for maintainers", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "maintainer@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      let selectCallCount = 0;
      const selectImpl = () => {
        selectCallCount++;
        if (selectCallCount === 1) {
          return makeChain([{ id: testOrgId, name: "Acme Corp", slug: "acme" }]);
        }
        if (selectCallCount === 2) {
          return makeChain([{ role: "maintainer" }]);
        }
        if (selectCallCount === 3) {
          // initial metric rows
          return makeChain([
            {
              date: new Date("2026-08-20T00:00:00Z"),
              totalPrReviews: 100,
              approvedPrs: 90,
              totalGuardrailViolations: 5,
              criticalViolations: 1,
            },
          ]);
        }
        // initial top repos
        return makeChain([
          {
            repoId: "repo-1",
            fullName: "acme/api",
            defaultBranch: "main",
            isActive: true,
            totalPrReviews: 100,
            approvedPrs: 90,
            totalGuardrailViolations: 5,
            criticalViolations: 1,
          },
        ]);
      };
      const dbSpy = spyOn(dbMock, "select").mockImplementation(selectImpl);
      const readDbSpy = spyOn(readDbMock, "select").mockImplementation(selectImpl);
      activeSpies.push(dbSpy, readDbSpy);

      const element = await OrgAnalyticsPage({
        params: Promise.resolve({ slug: "acme" }),
      });
      const html = renderToString(element as React.ReactElement);

      expect(html).toContain("Organization analytics");
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html).not.toMatch(/<main\b|role="main"/);
      expect(html).toContain('aria-current="page"');
      expect(html).toContain('role="region"');
      expect(html).toContain("Use the arrow keys");
      expect(html).toContain("Acme Corp");
      expect(html).toContain("100");
      expect(html).toContain("90");
      expect(html).toContain("90.0%");
    });
  });
});
