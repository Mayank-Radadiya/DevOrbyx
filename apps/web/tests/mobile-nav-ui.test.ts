import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as React from "react";
import * as fs from "node:fs";
import * as path from "node:path";
import * as navigation from "next/navigation";
import { renderToString } from "react-dom/server";
import { buildOrgNav, isNavItemActive, type NavItem } from "../src/components/layout/nav-config";
import { Sidebar } from "../src/components/layout/sidebar";
import { MobileNav } from "../src/components/layout/mobile-nav";

const WEB_ROOT = path.join(import.meta.dir, "..", "src");

function render(element: React.ReactElement): string {
  return renderToString(element);
}

describe("Task 89: Responsive workspace navigation (sidebar + mobile sheet)", () => {
  const activeSpies: Array<ReturnType<typeof spyOn>> = [];
  afterEach(() => {
    while (activeSpies.length) {
      activeSpies.pop()?.mockRestore();
    }
  });

  function mockPathname(pathname: string): void {
    activeSpies.push(spyOn(navigation, "usePathname").mockReturnValue(pathname));
    activeSpies.push(
      spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>)
    );
  }

  describe("Shared nav config (no navigation gaps)", () => {
    it("exposes every essential workspace route for an org", () => {
      const nav = buildOrgNav("acme");
      const base = "/dashboard/acme";

      expect(nav.primary.map((i: NavItem) => i.label)).toEqual([
        "Overview",
        "Repos",
        "Activity",
        "Analytics",
      ]);
      expect(nav.settings.map((i: NavItem) => i.href)).toEqual([
        `${base}/settings`,
        `${base}/settings/team`,
        `${base}/settings/billing`,
        `${base}/settings/costs`,
        `${base}/settings/budgets`,
        `${base}/settings/keys`,
        `${base}/settings/guardrails`,
        `${base}/settings/audit-logs`,
      ]);
      // Overview matches the workspace root exactly
      expect(nav.primary[0]?.exact).toBe(true);
      expect(nav.primary[0]?.href).toBe(base);
    });

    it("activates exact items only on an exact match", () => {
      const nav = buildOrgNav("acme");
      const overview = nav.primary[0]!;
      const repos = nav.primary[1]!;

      expect(isNavItemActive("/dashboard/acme", overview)).toBe(true);
      expect(isNavItemActive("/dashboard/acme/repos", overview)).toBe(false);
      expect(isNavItemActive("/dashboard/acme/repos", repos)).toBe(true);
      expect(isNavItemActive("/dashboard/acme/repos/123", repos)).toBe(true);
      // Prefix lookalikes must not match
      expect(isNavItemActive("/dashboard/acme-repos", repos)).toBe(false);
    });
  });

  describe("Desktop sidebar", () => {
    it("is hidden below md and sticky above it", () => {
      mockPathname("/dashboard/acme");
      const html = render(React.createElement(Sidebar, { orgSlug: "acme" }));

      expect(html).toContain('data-testid="app-sidebar"');
      expect(html).toContain("hidden");
      expect(html).toContain("md:flex");
      expect(html).toContain("sticky top-14");
    });

    it("renders all shared links plus the active org context", () => {
      mockPathname("/dashboard/acme/repos");
      const html = render(React.createElement(Sidebar, { orgSlug: "acme" }));

      for (const label of [
        "Overview",
        "Repos",
        "Activity",
        "Analytics",
        "Settings",
        "Team",
        "Billing",
        "Guardrails",
        "Audit Logs",
      ]) {
        expect(html).toContain(label);
      }
      expect(html).toContain('data-testid="sidebar-org-name"');
      expect(html).toContain("acme");

      // Active route is marked for assistive tech and styling
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
      expect(html).toMatch(/<a(?=[^>]*href="\/dashboard\/acme\/repos")[^>]*aria-current="page"/);
      expect(html).toContain("bg-sidebar-primary text-sidebar-primary-foreground");
      expect(html).toContain("focus-visible:inset-ring-sidebar-primary-foreground");
    });
  });

  describe("Mobile navigation bar", () => {
    it("renders only below md with hamburger, brand, and notification bell", () => {
      mockPathname("/dashboard/acme");
      const html = render(React.createElement(MobileNav, { orgSlug: "acme" }));

      expect(html).toContain('data-testid="mobile-nav"');
      expect(html).toContain("md:hidden");
      // Sits below popovers/dialogs (command palette, tooltips)
      expect(html).toContain("z-40");

      expect(html).toContain('aria-label="Open navigation menu"');
      expect(html).toContain('data-testid="mobile-nav-trigger"');
      expect(html).toContain('data-testid="mobile-nav-brand-link"');
      expect(html).toContain("acme");
      expect(html).toContain('data-testid="notification-bell-button"');
      expect(html).toContain('aria-label="Open command palette"');
      expect(html).toContain('aria-haspopup="dialog"');

      // Closed sheet must not leak into the DOM
      expect(html).not.toContain('data-testid="mobile-nav-sheet"');
    });

    it("wires every drawer link to close the sheet on activation", () => {
      const source = fs.readFileSync(
        path.join(WEB_ROOT, "components", "layout", "mobile-nav.tsx"),
        "utf8"
      );
      // Both nav groups pass the close handler through NavItemLink
      const wiringCount = source.match(/onNavigate=\{closeSheet\}/g)?.length ?? 0;
      expect(wiringCount).toBeGreaterThanOrEqual(2);
      expect(source).toContain("onOpenChange={setOpen}");
      // Profile + Sign Out live in the sheet footer per spec
      expect(source).toContain("User Profile");
      expect(source).toContain("Sign Out");
      expect(source).toContain('href="/settings/profile"');
    });
  });

  describe("Responsive breakpoint contract", () => {
    it("dashboard layout swaps Header for MobileNav below md and shows the sidebar above", () => {
      const source = fs.readFileSync(
        path.join(WEB_ROOT, "app", "dashboard", "[slug]", "layout.tsx"),
        "utf8"
      );
      expect(source).toContain("<MobileNav orgSlug={slug} orgName={org.name} />");
      // Desktop header yields to MobileNav on phones.
      expect(source).toContain('className="max-md:hidden"');
      expect(source).toContain("<Sidebar orgSlug={slug} orgName={org.name} orgs={memberOrgs} />");
    });

    it("drawer content scrolls instead of overflowing the viewport", () => {
      const source = fs.readFileSync(
        path.join(WEB_ROOT, "components", "layout", "mobile-nav.tsx"),
        "utf8"
      );
      expect(source).toContain("<ScrollArea");
    });

    it("exposes a focusable skip target inside the root main landmark", () => {
      const source = fs.readFileSync(
        path.join(WEB_ROOT, "app", "dashboard", "[slug]", "layout.tsx"),
        "utf8"
      );
      expect(source).toContain('href="#workspace-content"');
      expect(source).toContain('id="workspace-content" tabIndex={-1}');
      expect(source).not.toContain("<main");
    });
  });
});
