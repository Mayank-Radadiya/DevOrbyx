# Usage Limits & Progress UI (Task 76) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render org usage (active repos, monthly AI PR reviews, monthly AI chat queries) against active-plan limits on the Billing Settings page, with color-scaled progress bars, cycle-reset date, and an upgrade nudge for owners approaching Free-tier quotas.

**Architecture:** The server page calls the existing `getOrgUsage(org.id)` RSC helper (no API route) which already handles missing `org_usage` rows, 30-day rollover, and fail-open errors. It passes plain props to a new client `UsageCard` component that mirrors `pricing-card.tsx` conventions.

**Tech:** Next.js 16 App Router, React 19, shadcn/base-ui `Progress`, Tailwind v4 tokens (`bg-primary` / `bg-warning` / `bg-destructive`), `bun:test` + `renderToString`.

**Spec:** Task 76 brief (Usage Limits & Progress UI). Key acceptance points: UsageCard renders on billing page; bars reflect used vs limit; warning ≥75%, destructive >90%; unlimited quotas render ∞/"Unlimited" without NaN or broken bar; reset date displayed; stale/missing usage defaults to 0; viewers see metrics, only owners see upgrade CTA.

## Global Constraints

- Billing cycle math = **30 days** (`BILLING_CYCLE_DURATION_MS`), consistent with backend enforcement — NOT calendar month, despite brief's "+1 month" wording.
- `Number.POSITIVE_INFINITY` limits → show `{used} / ∞` + "Unlimited", never divide, never render `<Progress>`.
- Viewers/contributors always see usage; upgrade button ONLY when `isOwner && currentPlan === "free" && any metric ≥75%`.
- Step 0 before coding: skim `apps/web/node_modules/next/dist/docs/` index (Next 16 differs from training data).
- Repo working tree has uncommitted changes from parallel tasks — stage ONLY files listed in each task.
- All commands run from `/Users/aizen/Documents/Coding/DevOrbyx/apps/web`: `bun test tests/<file>`, `bun run typecheck`, `bun run lint`, `bun test`.

## Pre-flight Rulings (controller)

1. Brief paths `[orgSlug]` and `lib/utils/date.ts` don't exist; actual layout is `[slug]` route and `src/lib/utils/time.ts`. Ruling: follow real codebase layout; cycle helper goes in `lib/billing/usage.ts` next to existing cycle constants.
2. Reset date = start + N×30 days (rolling), matching `isBillingCycleExpired`, so UI never contradicts enforcement.

---

### Task 1: Cycle reset helper

**Files:**

- Modify: `apps/web/src/lib/billing/usage.ts`
- Test: `apps/web/tests/usage-metering.test.ts` (append describe block)

**Interfaces:**

- Produces: `getNextBillingCycleReset(billingCycleStart: Date | string | number, now?: Date): Date` — first instant strictly greater than `now` on the 30-day grid anchored at `billingCycleStart`; invalid dates return `now`.

- [ ] **Step 1: Write failing tests** (append to `tests/usage-metering.test.ts`; reuse its existing import style):

```ts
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
```

Import addition: `getNextBillingCycleReset` and `BILLING_CYCLE_DURATION_MS` from `../src/lib/billing/usage`.

- [ ] **Step 2: Run** `bun test tests/usage-metering.test.ts` → FAIL (not defined)
- [ ] **Step 3: Implement** in `src/lib/billing/usage.ts`, directly after `isBillingCycleExpired`:

```ts
/**
 * Next reset instant: billing_cycle_start advanced in 30-day steps until it lies
 * in the future (mirrors isBillingCycleExpired rollover semantics). Used by the
 * billing settings page to display when monthly counters will reset.
 */
export function getNextBillingCycleReset(
  billingCycleStart: Date | string | number,
  now: Date = new Date()
): Date {
  let reset =
    billingCycleStart instanceof Date ? new Date(billingCycleStart) : new Date(billingCycleStart);
  if (Number.isNaN(reset.getTime())) {
    return now;
  }
  while (reset.getTime() <= now.getTime()) {
    reset = new Date(reset.getTime() + BILLING_CYCLE_DURATION_MS);
  }
  return reset;
}
```

- [ ] **Step 4: Run** `bun test tests/usage-metering.test.ts` → PASS
- [ ] **Step 5: Commit** (stage only these two files):

```bash
git add apps/web/src/lib/billing/usage.ts apps/web/tests/usage-metering.test.ts
git commit -m "feat(billing): add 30-day billing cycle reset date helper"
```

---

### Task 2: UsageCard component

**Files:**

- Create: `apps/web/src/components/billing/usage-card.tsx`
- Test: create `apps/web/tests/usage-card-ui.test.ts`

**Interfaces:**

- Consumes: `PlanLimits`, `PlanTier`, `PLANS` from `@/lib/billing/plans`; `Card*` from `@/components/ui/card`; `Progress, ProgressTrack, ProgressIndicator` from `@/components/ui/progress`; `Button`, `Spinner`, `toastManager`, `cn`.
- Produces: `export function UsageCard(props: UsageCardProps)`, `export function usagePercent(used: number, limit: number): number | null`, `export function usageIndicatorClass(percent: number | null): string`, `export interface UsageCardProps { orgId: string; isOwner: boolean; currentPlan: PlanTier; activeRepos: number; monthlyPrReviews: number; monthlyChatQueries: number; limits: PlanLimits; resetDate: Date }`

- [ ] **Step 0:** Skim `node_modules/next/dist/docs/` index for App Router/client-component changes.
- [ ] **Step 1: Write failing tests** — create `tests/usage-card-ui.test.ts`:

```ts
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
      limits: { maxRepos: Number.POSITIVE_INFINITY, maxPrReviews: 10, maxChatQueries: 50 },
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
```

Note on timezone: if CI locale shifts the rendered date string, construct `resetDate` via `new Date(Date.UTC(2026, 9, 15))` and assert on the UTC-formatted output consistently — keep assertion and construction in the same zone.

- [ ] **Step 2: Run** `bun test tests/usage-card-ui.test.ts` → FAIL (module not found)
- [ ] **Step 3: Implement** `src/components/billing/usage-card.tsx`:

```tsx
"use client";

import { useState } from "react";
import { toastManager } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress, ProgressTrack, ProgressIndicator } from "@/components/ui/progress";
import { PLANS, type PlanLimits, type PlanTier } from "@/lib/billing/plans";

const BILLING_ERROR_TOAST = {
  title: "Billing Unavailable",
  description: "Unable to connect to the billing provider. Please try again later.",
  type: "error" as const,
};

/** Percent of quota used; null when the limit is unlimited or not positive. */
export function usagePercent(used: number, limit: number): number | null {
  if (!Number.isFinite(limit) || limit <= 0) {
    return null;
  }
  return Math.min(100, Math.max(0, (used / limit) * 100));
}

/** >90% destructive, >=75% warning, otherwise primary. */
export function usageIndicatorClass(percent: number | null): string {
  if (percent === null) {
    return "";
  }
  if (percent > 90) {
    return "bg-destructive";
  }
  if (percent >= 75) {
    return "bg-warning";
  }
  return "bg-primary";
}

interface MetricRowProps {
  label: string;
  used: number;
  limit: number;
}

function MetricRow({ label, used, limit }: MetricRowProps) {
  const percent = usagePercent(used, limit);
  const unlimited = !Number.isFinite(limit);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums text-foreground">
          {unlimited ? (
            <>
              {used} / <span aria-hidden="true">∞</span>
              <span className="sr-only">Unlimited</span>
            </>
          ) : (
            `${used} / ${limit}`
          )}
        </span>
      </div>
      {percent !== null ? (
        <Progress value={percent}>
          <ProgressTrack>
            <ProgressIndicator className={usageIndicatorClass(percent)} />
          </ProgressTrack>
        </Progress>
      ) : (
        <p className="text-muted-foreground text-xs">Unlimited on your current plan.</p>
      )}
    </div>
  );
}

export interface UsageCardProps {
  orgId: string;
  isOwner: boolean;
  currentPlan: PlanTier;
  activeRepos: number;
  monthlyPrReviews: number;
  monthlyChatQueries: number;
  limits: PlanLimits;
  resetDate: Date;
}

export function UsageCard({
  orgId,
  isOwner,
  currentPlan,
  activeRepos,
  monthlyPrReviews,
  monthlyChatQueries,
  limits,
  resetDate,
}: UsageCardProps) {
  const [isUpgrading, setIsUpgrading] = useState(false);

  const approachingLimit = [
    usagePercent(activeRepos, limits.maxRepos),
    usagePercent(monthlyPrReviews, limits.maxPrReviews),
    usagePercent(monthlyChatQueries, limits.maxChatQueries),
  ].some((percent) => percent !== null && percent >= 75);

  const canUpgrade = isOwner && currentPlan === "free" && approachingLimit;

  const handleUpgrade = async () => {
    if (isUpgrading) return;
    setIsUpgrading(true);
    try {
      const priceId = PLANS.find((plan) => plan.id === "pro")?.stripePriceIds[0];
      if (!priceId) return;
      const res = await fetch(`/api/orgs/${orgId}/billing/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price_id: priceId }),
      });
      if (!res.ok) {
        toastManager.add(BILLING_ERROR_TOAST);
        return;
      }
      const data: { url?: string } = await res.json();
      if (!data.url) {
        toastManager.add(BILLING_ERROR_TOAST);
        return;
      }
      window.location.href = data.url;
    } catch {
      toastManager.add(BILLING_ERROR_TOAST);
    } finally {
      setIsUpgrading(false);
    }
  };

  const resetLabel = resetDate.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Usage</CardTitle>
        <CardDescription>
          Current consumption against your plan limits for this billing cycle.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <MetricRow label="Active Repositories" used={activeRepos} limit={limits.maxRepos} />
        <MetricRow label="AI PR Reviews" used={monthlyPrReviews} limit={limits.maxPrReviews} />
        <MetricRow
          label="AI Chat Queries"
          used={monthlyChatQueries}
          limit={limits.maxChatQueries}
        />
      </CardContent>
      <CardFooter className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <p className="text-muted-foreground text-xs">Limits will reset on {resetLabel}.</p>
        {canUpgrade && (
          <Button onClick={handleUpgrade} disabled={isUpgrading} size="sm">
            {isUpgrading ? (
              <>
                <Spinner className="size-4" />
                Redirecting to Stripe...
              </>
            ) : (
              "Upgrade Plan"
            )}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
```

If `@/components/ui/toast` exports `toastManager` differently at build time, mirror whatever `pricing-card.tsx` imports (it is the reference implementation).

- [ ] **Step 4: Run** `bun test tests/usage-card-ui.test.ts` → PASS (adjust only if base-ui Progress SSR markup differs; assertions target our own class names and slots)
- [ ] **Step 5: Commit**:

```bash
git add apps/web/src/components/billing/usage-card.tsx apps/web/tests/usage-card-ui.test.ts
git commit -m "feat(billing): add UsageCard quota display component"
```

---

### Task 3: Page integration

**Files:**

- Modify: `apps/web/src/app/dashboard/[slug]/settings/billing/page.tsx`
- Modify: `apps/web/tests/billing-ui.test.ts`

**Interfaces:**

- Consumes: `getOrgUsage` (from `@/lib/billing/usage`) returning `{ usage: OrgUsage | null; plan: string; limits: PlanLimits; failedOpen? }`; `getNextBillingCycleReset` (Task 1); `UsageCard` + props (Task 2).

- [ ] **Step 1: Update failing page tests first** in `tests/billing-ui.test.ts`:

Replace `mockBillingPageDb` with a 4-select version (`getOrgUsage` performs selects #3 org-by-id and #4 usage row):

```ts
function mockBillingPageDb(
  org: unknown,
  membership: Array<{ role: string }>,
  usageRow: unknown = null
) {
  let selectCallCount = 0;
  return spyOn(dbMock, "select").mockImplementation(() => {
    selectCallCount++;
    let result: unknown[];
    if (selectCallCount === 1 || selectCallCount === 3) {
      result = [org]; // org lookup (page by slug, getOrgUsage by id)
    } else if (selectCallCount === 2) {
      result = membership;
    } else {
      result = usageRow ? [usageRow] : []; // org_usage row (missing → zeros default)
    }
    const chain: MockDbChain = {
      from: () => chain,
      innerJoin: () => chain,
      where: () => chain,
      limit: async () => result,
    };
    return chain;
  });
}
```

Add usage fixture near other mocks:

```ts
const mockUsageRow = {
  id: "e1111111-1111-1111-1111-111111111111",
  orgId: testOrgId,
  activeRepos: 1,
  monthlyPrReviews: 8,
  monthlyChatQueries: 40,
  billingCycleStart: new Date("2026-08-01"),
};
```

Append tests:

```ts
it("renders the usage card with metered counters for owners", async () => {
  const dbSpy = mockBillingPageDb(mockOrgRow, [{ role: "owner" }], mockUsageRow);
  activeSpies.push(dbSpy);

  const html = await renderPage();

  expect(html).toContain("Usage");
  expect(html).toContain("Active Repositories");
  expect(html).toContain("1 / 1");
  expect(html).toContain("8 / 10");
  expect(html).toContain("40 / 50");
  expect(html).toContain("Limits will reset on");
});

it("viewers see usage metrics but no Upgrade Plan button", async () => {
  const dbSpy = mockBillingPageDb(mockOrgRow, [{ role: "viewer" }], mockUsageRow);
  activeSpies.push(dbSpy);

  const html = await renderPage();

  expect(html).toContain("Active Repositories");
  expect(html).not.toContain(">Upgrade Plan<");
});

it("missing org_usage row still renders zeros instead of crashing", async () => {
  const dbSpy = mockBillingPageDb(mockOrgRow, [{ role: "owner" }]);
  activeSpies.push(dbSpy);

  const html = await renderPage();

  expect(html).toContain("0 / 1");
  expect(html).toContain("0 / 10");
  expect(html).toContain("0 / 50");
});
```

Run: `bun test tests/billing-ui.test.ts` → FAIL (page doesn't render Usage yet).

- [ ] **Step 2: Wire the page** in `src/app/dashboard/[slug]/settings/billing/page.tsx`:

Add imports:

```ts
import { getOrgUsage, getNextBillingCycleReset } from "@/lib/billing/usage";
import { UsageCard } from "@/components/billing/usage-card";
```

After the membership check (after line ~77, where `isOwner` is defined):

```ts
// 3. Load metered usage + plan limits for the usage dashboard.
// Missing org_usage rows (fresh orgs) degrade to zeroed counters via getOrgUsage.
const { usage, limits } = await getOrgUsage(org.id);
const resetDate = getNextBillingCycleReset(usage?.billingCycleStart ?? new Date());
```

Insert directly BELOW the Current Plan `<Card>` closing tag (before the `{!isOwner && (...)}` read-only alert):

```tsx
{
  /* Usage This Cycle */
}
<UsageCard
  orgId={org.id}
  isOwner={isOwner}
  currentPlan={currentPlan}
  activeRepos={usage?.activeRepos ?? 0}
  monthlyPrReviews={usage?.monthlyPrReviews ?? 0}
  monthlyChatQueries={usage?.monthlyChatQueries ?? 0}
  limits={limits}
  resetDate={resetDate}
/>;
```

- [ ] **Step 3: Run** `bun test tests/billing-ui.test.ts` → PASS (all pre-existing tests must also pass unchanged)

- [ ] **Step 4: Full verification** from `apps/web`:

```bash
bun run typecheck && bun run lint && bun test
```

Fix any failures introduced by these changes only.

- [ ] **Step 5: Self-review diff** (`git diff HEAD~N`) for scope creep/debug leftovers, then commit:

```bash
git add apps/web/src/app/dashboard/\[slug\]/settings/billing/page.tsx apps/web/tests/billing-ui.test.ts
git commit -m "feat(billing): surface plan usage limits on billing settings page"
```

---

## Out of Scope (do NOT build)

- Backend limit enforcement (Task 75, done)
- Global app-wide warning banner
- Schema/migration changes
- Stripe webhook changes
