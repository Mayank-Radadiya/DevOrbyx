import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import * as ssoConnectionsModule from "../src/lib/sso/connections";
import SsoSettingsPage, { generateMetadata } from "../src/app/dashboard/[slug]/settings/sso/page";
import { SSOConfiguration } from "../src/components/settings/sso-configuration";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  where: (condition?: unknown) => MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "f1111111-1111-1111-1111-111111111111";
const testOrgId = "a2222222-2222-2222-2222-222222222222";

const mockAuthSession = {
  user: { id: testUserId, email: "owner@acme.com" },
  session: { id: "sess_1", userId: testUserId },
};

const mockOrgRow = {
  id: testOrgId,
  name: "Acme Corp",
  slug: "acme-corp",
  plan: "free",
  createdAt: new Date("2026-01-01"),
};

function mockSsoPageDb(org: unknown, membership: Array<{ role: string }>) {
  let selectCallCount = 0;
  return spyOn(dbMock, "select").mockImplementation(() => {
    selectCallCount++;
    const result = selectCallCount === 1 ? [org] : membership;
    const chain: MockDbChain = {
      from: () => chain,
      where: () => chain,
      limit: async () => result,
    };
    return chain;
  });
}

async function renderPage(overrides?: {
  org?: unknown;
  membership?: Array<{ role: string }>;
}): Promise<string> {
  const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockAuthSession);
  try {
    const element = await SsoSettingsPage({
      params: Promise.resolve({ slug: "acme-corp" }),
    });
    void overrides;
    return renderToString(element);
  } finally {
    authSpy.mockRestore();
  }
}

describe("Task 116: SSO Settings UI", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  it("generates correct dynamic metadata for sso settings page", async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ slug: "acme-corp" }),
    });
    expect(metadata.title).toBe("Single Sign-On | acme-corp | DevOrbyx");
  });

  it("redirects unauthenticated callers to /sign-in with sso callbackUrl", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
    activeSpies.push(authSpy);

    let redirectedUrl = "";
    const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
      redirectedUrl = url;
      throw new Error(`NEXT_REDIRECT: ${url}`);
    }) as unknown as typeof navigation.redirect);
    activeSpies.push(navSpy);

    try {
      await SsoSettingsPage({ params: Promise.resolve({ slug: "acme-corp" }) });
    } catch (err: unknown) {
      const error = err as Error;
      expect(error.message).toContain("NEXT_REDIRECT");
    }

    expect(redirectedUrl).toBe("/sign-in?callbackUrl=/dashboard/acme-corp/settings/sso");
  });

  it("redirects non-owner members back to settings", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockAuthSession);
    activeSpies.push(authSpy);
    const selectSpy = mockSsoPageDb(mockOrgRow, [{ role: "maintainer" }]);
    activeSpies.push(selectSpy);

    let redirectedUrl = "";
    const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
      redirectedUrl = url;
      throw new Error(`NEXT_REDIRECT: ${url}`);
    }) as unknown as typeof navigation.redirect);
    activeSpies.push(navSpy);

    try {
      await SsoSettingsPage({ params: Promise.resolve({ slug: "acme-corp" }) });
    } catch (err: unknown) {
      const error = err as Error;
      expect(error.message).toContain("NEXT_REDIRECT");
    }

    expect(redirectedUrl).toBe("/dashboard/acme-corp/settings");
  });

  it("renders the enterprise paywall for free-plan owners", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockAuthSession);
    activeSpies.push(authSpy);
    const selectSpy = mockSsoPageDb(mockOrgRow, [{ role: "owner" }]);
    activeSpies.push(selectSpy);

    const html = await renderPage();

    expect(html).toContain('data-testid="sso-upgrade-paywall"');
    expect(html).toContain("Upgrade Required");
    expect(html).toMatch(
      /<a[^>]*data-testid="upgrade-billing-link"[^>]*href="\/dashboard\/acme-corp\/settings\/billing"/
    );
    expect(html).toContain("Upgrade to Enterprise");
    expect(html).not.toContain('data-testid="sso-configuration"');
  });

  it("renders the SSO configuration for enterprise owners", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockAuthSession);
    activeSpies.push(authSpy);
    const selectSpy = mockSsoPageDb({ ...mockOrgRow, plan: "enterprise" }, [{ role: "owner" }]);
    activeSpies.push(selectSpy);

    const connListSpy = spyOn(ssoConnectionsModule, "listConnections").mockResolvedValue([
      {
        id: "b3333333-3333-3333-3333-333333333333",
        orgId: testOrgId,
        tenant: "acme.com",
        product: "devorbit",
        provider: "saml",
        metadataUrl: null,
        clientId: "cid_123",
        enforceSso: false,
        status: "active",
        createdAt: new Date("2026-08-01"),
      },
    ]);
    activeSpies.push(connListSpy);
    const spConfigSpy = spyOn(ssoConnectionsModule, "getSpConfig").mockResolvedValue({
      acsUrl: "http://localhost:3000/api/auth/sso/callback",
      entityId: "https://sso.boxyhq.com",
      baseUrl: "http://localhost:3000",
    });
    activeSpies.push(spConfigSpy);

    const html = await renderPage();

    expect(html).toContain('data-testid="sso-configuration"');
    expect(html).toContain("/api/auth/sso/callback");
    expect(html).toContain("https://sso.boxyhq.com");
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).not.toMatch(/<main\b/);
    expect(html).toContain("acme.com");
    expect(html).not.toContain('data-testid="sso-upgrade-paywall"');
  });

  it("renders the empty connections state and named protocol and metadata controls", () => {
    const html = renderToString(
      React.createElement(SSOConfiguration, {
        orgId: testOrgId,
        orgSlug: "acme-corp",
        initialConnections: [],
        spConfig: { acsUrl: "/callback", entityId: "/entity", baseUrl: "/" },
      })
    );

    expect(html).toContain("No SSO connections yet");
    expect(html).toContain('id="sso-provider-label"');
    expect(html).toMatch(/<button[^>]*aria-labelledby="sso-provider-label"[^>]*>/);
    expect(html).toContain('for="sso-tenant"');
    expect(html).toContain('aria-describedby="sso-metadata-help"');
    expect(html).toContain('aria-label="Copy ACS URL"');
  });

  it("SSOConfiguration renders connection rows with provider and status badges", () => {
    const html = renderToString(
      React.createElement(SSOConfiguration, {
        orgId: testOrgId,
        orgSlug: "acme-corp",
        initialConnections: [
          {
            id: "b3333333-3333-3333-3333-333333333333",
            orgId: testOrgId,
            tenant: "acme.com",
            product: "devorbit",
            provider: "oidc",
            metadataUrl: null,
            clientId: "cid_456",
            enforceSso: true,
            status: "active",
            createdAt: new Date("2026-08-01"),
          },
        ],
        spConfig: {
          acsUrl: "http://localhost:3000/api/auth/sso/callback",
          entityId: "https://sso.boxyhq.com",
          baseUrl: "http://localhost:3000",
        },
      })
    );

    expect(html).toContain("acme.com");
    expect(html).toContain("oidc");
    expect(html).toContain('data-testid="enforce-toggle-acme.com"');
    expect(html).toContain("checked");
    expect(html).toContain("Add SSO Connection");
  });
});
