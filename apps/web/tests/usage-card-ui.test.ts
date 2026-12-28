import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { UsageCard, usageIndicatorClass, usagePercent } from "../src/components/billing/usage-card";
import { PLAN_LIMITS } from "../src/lib/billing/plans";

const baseProps = {
  orgId: "d1111111-1111-1111-1111-111111111111",
  isOwner: true,
  currentPlan: "free" as const,
  activeRepos: 0,
  monthlyPrReviews: 0,
  monthlyChatQueries: 0,
  limits: PLAN_LIMITS.free,
  resetDate: new Date("2026-10-15T12:34:56Z"),
};

function renderCard(overrides: Partial<typeof baseProps> = {}): string {
  return renderToString(React.createElement(UsageCard, { ...baseProps, ...overrides }));
}

describe("Task 76: UsageCard unit helpers", () => {
  it("computes percent of finite limits and caps at 100", () => {
    expect(usagePercent(45, 50)).toBe(90);
    expect(usagePercent(60, 50)).toBe(100);
    expect(usagePercent(-3, 50)).toBe(0);
  });

  it("returns null for unlimited or non-positive limits", () => {
    expect(usagePercent(5, Number.POSITIVE_INFINITY)).toBeNull();
    expect(usagePercent(5, 0)).toBeNull();
  });

  it("maps percent bands to primary/warning/destructive", () => {
    expect(usageIndicatorClass(74)).toBe("bg-primary");
    expect(usageIndicatorClass(75)).toBe("bg-warning");
    expect(usageIndicatorClass(90)).toBe("bg-warning");
    expect(usageIndicatorClass(91)).toBe("bg-destructive");
    expect(usageIndicatorClass(null)).toBe("");
  });
});

describe("Task 76: UsageCard rendering", () => {
  it("The Infinity Math Test: renders Unlimited text, no progress track, no NaN", () => {
    const html = renderCard({
      activeRepos: 5,
      limits: {
        maxRepos: Number.POSITIVE_INFINITY,
        maxPrReviews: Number.POSITIVE_INFINITY,
        maxChatQueries: Number.POSITIVE_INFINITY,
      },
    });
    expect(html).toContain("Unlimited");
    expect(html).toContain("∞");
    expect(html).toContain("5 / ∞");
    expect(html).not.toContain('data-slot="progress-track"');
    expect(html).not.toContain("NaN");
  });

  it("renders finite metric counts and labels", () => {
    const html = renderCard({ activeRepos: 1 });
    expect(html).toContain("Active Repositories");
    expect(html).toContain("AI PR Reviews");
    expect(html).toContain("AI Chat Queries");
    expect(html).toContain("1 / 1");
    expect(html).toContain('data-slot="progress-indicator"');
  });

  it("names finite meters and announces the value and its range", () => {
    const html = renderCard({ monthlyPrReviews: 8 });
    const meter = html.match(/<div[^>]*aria-label="AI PR Reviews"[^>]*>/)?.[0] ?? "";
    expect(meter).toContain('role="progressbar"');
    expect(meter).toContain('aria-valuemin="0"');
    expect(meter).toContain('aria-valuemax="100"');
    expect(meter).toContain('aria-valuenow="80"');
    expect(meter).toContain('aria-valuetext="8 of 10 used"');
  });

  it("defaults to zero usage without crashing (stale data edge case)", () => {
    const html = renderCard();
    expect(html).toContain("0 / 1");
    expect(html).toContain("Limits will reset on");
  });

  it("shows Upgrade Plan for owners on free plan approaching limits", () => {
    const html = renderCard({ activeRepos: 1 }); // 100% of free repo quota
    expect(html).toContain("Upgrade Plan");
  });

  it("hides Upgrade Plan for non-owners even when approaching limits", () => {
    const html = renderCard({ isOwner: false, activeRepos: 1 });
    expect(html).not.toContain("Upgrade Plan");
    expect(html).toContain("Active Repositories"); // metrics still visible
  });

  it("hides Upgrade Plan below the 75% threshold", () => {
    const html = renderCard({ monthlyPrReviews: 7 }); // 70% of 10
    expect(html).not.toContain("Upgrade Plan");
  });

  it("colors the indicator by threshold band", () => {
    expect(renderCard({ activeRepos: 1 })).toContain("bg-destructive"); // 100%
    expect(renderCard({ monthlyPrReviews: 8 })).toContain("bg-warning"); // 80%
    expect(renderCard({ monthlyChatQueries: 20 })).toContain("bg-primary"); // 40%
  });

  it("formats the reset date as 'Oct 15, 2026'", () => {
    const html = renderCard();
    expect(html).toContain("Oct 15, 2026");
  });
});
