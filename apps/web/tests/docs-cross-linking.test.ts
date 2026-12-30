import { existsSync } from "node:fs";
import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { Footer as DashboardFooter } from "../src/components/layout/footer";
import { Nav } from "../src/components/landing/nav";
import { Footer as LandingFooter } from "../src/components/landing/footer";
import { FinalCtaSection } from "../src/components/landing/final-cta-section";
import { MarketingFooter } from "../src/components/marketing/marketing-footer";

const expectedDocsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "/developers/api";

describe("Documentation cross-linking", () => {
  it.each([
    ["Dashboard footer", DashboardFooter, "Documentation"],
    ["Landing footer", LandingFooter, "Documentation"],
    ["Landing final CTA", FinalCtaSection, "Read the docs"],
    ["Marketing footer", MarketingFooter, "Documentation"],
  ] as const)("%s links to the configured documentation", (_name, Component, label) => {
    const html = renderToString(React.createElement(Component));
    const anchors = Array.from(html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g));
    const docs = anchors.find(([, , content]) => content.includes(label));
    expect(docs?.[1]).toContain(`href="${expectedDocsUrl}"`);
    expect(html).not.toMatch(/docs\.devorbit\.com/);
  });

  it("links the unified public navigation to the first-party developer reference", () => {
    const html = renderToString(React.createElement(Nav));
    expect(html).toMatch(/<a\b[^>]*href="\/developers\/api"[^>]*>Developers<\/a>/);
    expect(html).not.toMatch(/docs\.devorbit\.com/);
  });

  it("keeps the supplemental workspace and marketing footer links", () => {
    const dashboard = renderToString(React.createElement(DashboardFooter));
    expect(dashboard).toContain('data-testid="dashboard-footer"');
    expect(dashboard).toContain('data-testid="footer-docs-link"');
    expect(dashboard).toContain('href="/developers/api"');
    expect(dashboard).toContain('href="/status"');

    const marketing = renderToString(React.createElement(MarketingFooter));
    expect(marketing).toContain("REST API Reference");
  });

  it("ships the fallback developer reference page", () => {
    expect(existsSync(new URL("../src/app/developers/api/page.tsx", import.meta.url))).toBe(true);
  });
});
