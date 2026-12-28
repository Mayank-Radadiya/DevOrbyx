import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import ScimSettingsPage, { generateMetadata } from "../src/app/dashboard/[slug]/settings/scim/page";
import { ScimConfig } from "../src/components/settings/scim-config";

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
    orderBy: () => chain,
    limit: async () => rows,
    offset: () => chain,
    then: (resolve: (value: unknown[]) => void, reject: (reason?: unknown) => void) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  return chain;
}

type MockDbClient = {
  select: (fields?: unknown) => Record<string, unknown>;
};
const dbMock = db as unknown as MockDbClient;

describe("Task 117: SCIM Configuration UI & Settings Page", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  it("generateMetadata returns accurate page title and description", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ slug: "acme-corp" }) });
    expect(meta.title).toBe("SCIM 2.0 Directory Sync | acme-corp | DevOrbyx");
    expect(meta.description).toContain("SCIM 2.0 automated user provisioning");
  });

  it("redirects unauthenticated users to sign-in page", async () => {
    const authSpy = spyOn(authApi, "getSession").mockImplementation(async () => null);
    activeSpies.push(authSpy);

    const redirectSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
      throw new Error(`REDIRECT:${url}`);
    }) as any);
    activeSpies.push(redirectSpy);

    try {
      await ScimSettingsPage({ params: Promise.resolve({ slug: "acme-corp" }) });
    } catch (e: any) {
      expect(e.message).toContain(
        "REDIRECT:/sign-in?callbackUrl=/dashboard/acme-corp/settings/scim"
      );
    }
  });

  it("redirects non-owner roles (viewer, contributor, maintainer) to organization settings", async () => {
    const maintUserId = "user-maint-123";
    const maintOrgId = "org-maint-123";

    const authSpy = spyOn(authApi, "getSession").mockImplementation(async () => ({
      user: { id: maintUserId, email: "maintainer@example.com" },
      session: { id: "sess_1", userId: maintUserId },
    }));
    activeSpies.push(authSpy);

    let selectCount = 0;
    const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        return makeChain([
          { id: maintOrgId, name: "Acme Maintainer Org", slug: "org-maint", plan: "enterprise" },
        ]);
      }
      return makeChain([{ role: "maintainer" }]);
    });
    activeSpies.push(dbSpy);

    const redirectSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
      throw new Error(`REDIRECT:${url}`);
    }) as any);
    activeSpies.push(redirectSpy);

    try {
      await ScimSettingsPage({ params: Promise.resolve({ slug: "org-maint" }) });
    } catch (e: any) {
      expect(e.message).toContain("/dashboard/org-maint/settings");
    }
  });

  it("renders Enterprise Upgrade Paywall when organization is on Free or Pro tier", async () => {
    const ownerUserId = "user-owner-123";
    const proOrgId = "org-pro-123";

    const authSpy = spyOn(authApi, "getSession").mockImplementation(async () => ({
      user: { id: ownerUserId, email: "owner@example.com" },
      session: { id: "sess_1", userId: ownerUserId },
    }));
    activeSpies.push(authSpy);

    let selectCount = 0;
    const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        return makeChain([{ id: proOrgId, name: "Pro Org", slug: "pro-org", plan: "pro" }]);
      }
      return makeChain([{ role: "owner" }]);
    });
    activeSpies.push(dbSpy);

    const jsx = await ScimSettingsPage({ params: Promise.resolve({ slug: "pro-org" }) });
    const html = renderToString(jsx);

    expect(html).toContain("Enterprise Feature");
    expect(html).toContain("Upgrade Required");
    expect(html).toContain("scim-upgrade-paywall");
    expect(html).toContain("Upgrade to Enterprise");
  });

  it("renders SCIM Configuration UI for Enterprise tier organization owner", async () => {
    const entOwnerId = "user-ent-123";
    const entOrgId = "org-ent-123";

    const authSpy = spyOn(authApi, "getSession").mockImplementation(async () => ({
      user: { id: entOwnerId, email: "owner@example.com" },
      session: { id: "sess_1", userId: entOwnerId },
    }));
    activeSpies.push(authSpy);

    let selectCount = 0;
    const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
      selectCount++;
      if (selectCount === 1) {
        return makeChain([
          { id: entOrgId, name: "Enterprise Org", slug: "ent-org", plan: "enterprise" },
        ]);
      }
      if (selectCount === 2) {
        return makeChain([{ role: "owner" }]);
      }
      return makeChain([]); // no active token yet
    });
    activeSpies.push(dbSpy);

    const jsx = await ScimSettingsPage({ params: Promise.resolve({ slug: "ent-org" }) });
    const html = renderToString(jsx);

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).not.toMatch(/<main\b/);
    expect(html).toContain("SCIM 2.0 Base URL");
    expect(html).toContain(`/api/scim/v2/${entOrgId}`);
    expect(html).toContain("SCIM Authentication Token");
    expect(html).toContain("Identity Provider Setup Guide");
    expect(html).toContain("Okta SCIM Integration");
  });

  it("ScimConfig component renders empty state and active token states correctly", () => {
    // 1. Empty state
    const emptyJsx = React.createElement(ScimConfig, {
      orgId: "org-1",
      orgSlug: "acme",
      initialToken: null,
      baseUrl: "https://devorbit.app/api/scim/v2/org-1",
    });
    const emptyHtml = renderToString(emptyJsx);
    expect(emptyHtml).toContain("No SCIM Token Configured");
    expect(emptyHtml).toContain("Generate SCIM Token");

    // 2. Active token state
    const activeJsx = React.createElement(ScimConfig, {
      orgId: "org-1",
      orgSlug: "acme",
      initialToken: {
        id: "tok-1",
        orgId: "org-1",
        prefix: "do_scim_12345678",
        lastUsedAt: new Date("2026-08-20"),
        createdAt: new Date("2026-08-15"),
      },
      baseUrl: "https://devorbit.app/api/scim/v2/org-1",
    });
    const activeHtml = renderToString(activeJsx);
    expect(activeHtml).toContain("Active Bearer Token");
    expect(activeHtml).toContain("do_scim_12345678...");
    expect(activeHtml).not.toContain("scim-token-secret-display");
    expect(activeHtml).toContain("Regenerate Token");
    expect(activeHtml).toContain("Revoke Token");
  });
});
