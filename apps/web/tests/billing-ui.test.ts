import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import BillingSettingsPage, {
  generateMetadata,
} from "../src/app/dashboard/[slug]/settings/billing/page";
import { ManageSubscriptionButton } from "../src/components/billing/pricing-card";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "c1111111-1111-1111-1111-111111111111";
const testOrgId = "d1111111-1111-1111-1111-111111111111";

const mockUsageRow = {
  id: "e1111111-1111-1111-1111-111111111111",
  orgId: testOrgId,
  activeRepos: 1,
  monthlyPrReviews: 8,
  monthlyChatQueries: 40,
  billingCycleStart: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
};

const mockAuthSession = {
  user: { id: testUserId, email: "user@example.com" },
  session: { id: "sess_1", userId: testUserId },
};

const mockOrgRow = {
  id: testOrgId,
  name: "Acme Corp",
  slug: "acme-corp",
  plan: "free",
  stripeCustomerId: null,
  createdAt: new Date("2026-01-01"),
};

/**
 * Mocks the four sequential selects performed by the billing page:
 * 1. organization lookup by slug
 * 2. membership role lookup
 * 3. getOrgUsage organization lookup by id
 * 4. getOrgUsage metered usage row (missing → zeros default)
 */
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

async function renderPage(searchParams: Record<string, string> = {}): Promise<string> {
  const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockAuthSession);
  const restoreAuth = () => authSpy.mockRestore();
  try {
    const element = await BillingSettingsPage({
      params: Promise.resolve({ slug: "acme-corp" }),
      searchParams: Promise.resolve(searchParams),
    });
    return renderToString(element);
  } finally {
    restoreAuth();
  }
}

describe("Task 74: Billing & Subscription Management UI", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  it("generates correct dynamic metadata for billing page", async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ slug: "acme-corp" }),
      searchParams: Promise.resolve({}),
    });
    expect(metadata.title).toBe("Billing | acme-corp | DevOrbyx");
  });

  it("redirects unauthenticated callers to /sign-in with billing callbackUrl", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
    activeSpies.push(authSpy);

    let redirectedUrl = "";
    const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
      redirectedUrl = url;
      throw new Error(`NEXT_REDIRECT: ${url}`);
    }) as unknown as typeof navigation.redirect);
    activeSpies.push(navSpy);

    try {
      await BillingSettingsPage({
        params: Promise.resolve({ slug: "acme-corp" }),
        searchParams: Promise.resolve({}),
      });
    } catch (err: unknown) {
      const error = err as Error;
      expect(error.message).toContain("NEXT_REDIRECT");
    }

    expect(redirectedUrl).toBe("/sign-in?callbackUrl=/dashboard/acme-corp/settings/billing");
  });

  it("The Read-Only RBAC Test: viewers see no Upgrade or Manage Subscription buttons", async () => {
    const dbSpy = mockBillingPageDb(mockOrgRow, [{ role: "viewer" }]);
    activeSpies.push(dbSpy);

    const html = await renderPage();

    expect(html).toContain("Current Plan");
    expect(html).toMatch(/data-slot="card-title"[^>]*>Current Plan</);
    expect(html).toMatch(/data-slot="badge"[^>]*>Free</);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).not.toMatch(/<main[ >]/);
    expect(html).toContain("Free");
    expect(html).toContain("Only organization owners can manage billing");
    expect(html).not.toContain("Upgrade to Pro");
    expect(html).not.toContain("Manage Subscription");
  });

  it("contributors also get a read-only view without mutation buttons", async () => {
    const dbSpy = mockBillingPageDb(mockOrgRow, [{ role: "contributor" }]);
    activeSpies.push(dbSpy);

    const html = await renderPage();

    expect(html).not.toContain("Upgrade to Pro");
    expect(html).not.toContain("Manage Subscription");
    expect(html).toContain("Only organization owners can manage billing");
  });

  it("renders the Free owner's upgrade button disabled until hydration", async () => {
    const dbSpy = mockBillingPageDb(mockOrgRow, [{ role: "owner" }]);
    activeSpies.push(dbSpy);

    const html = await renderPage();

    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>Upgrade to Pro<\/button>/);
    expect(html).not.toContain("Manage Subscription");
  });

  it("renders all three pricing tiers with Enterprise as contact-sales", async () => {
    const dbSpy = mockBillingPageDb(mockOrgRow, [{ role: "owner" }]);
    activeSpies.push(dbSpy);

    const html = await renderPage();

    expect(html).toContain("Free");
    expect(html).toContain("Pro");
    expect(html).toContain("Enterprise");
    expect(html).toContain("Contact Sales");
  });

  it("owners on a paid plan see Manage Subscription instead of Upgrade", async () => {
    const paidOrg = { ...mockOrgRow, plan: "pro", stripeCustomerId: "cus_123" };
    const dbSpy = mockBillingPageDb(paidOrg, [{ role: "owner" }]);
    activeSpies.push(dbSpy);

    const html = await renderPage();

    expect(html).toContain("Manage Subscription");
    expect(html).not.toContain("Upgrade to Pro");
  });

  it("renders success banner when redirected back with ?success=true", async () => {
    const dbSpy = mockBillingPageDb(mockOrgRow, [{ role: "owner" }]);
    activeSpies.push(dbSpy);

    const html = await renderPage({ success: "true" });

    expect(html).toContain("Subscription upgraded successfully");
  });

  it("renders cancellation banner when redirected back with ?canceled=true", async () => {
    const dbSpy = mockBillingPageDb(mockOrgRow, [{ role: "owner" }]);
    activeSpies.push(dbSpy);

    const html = await renderPage({ canceled: "true" });

    expect(html).toContain("Checkout canceled");
  });

  it("renders no banners when query params are absent", async () => {
    const dbSpy = mockBillingPageDb(mockOrgRow, [{ role: "owner" }]);
    activeSpies.push(dbSpy);

    const html = await renderPage();

    expect(html).not.toContain("Subscription upgraded successfully");
    expect(html).not.toContain("Checkout canceled");
  });

  it("ManageSubscriptionButton renders its label", () => {
    const html = renderToString(
      React.createElement(ManageSubscriptionButton, { orgId: testOrgId })
    );
    expect(html).toContain("Manage Subscription");
  });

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

    expect(html).toContain("No usage recorded this cycle.");
    expect(html).toContain("0 / 1");
    expect(html).toContain("0 / 10");
    expect(html).toContain("0 / 50");
  });
});
