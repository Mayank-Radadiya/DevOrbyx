import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { Footer as DashboardFooter } from "../src/components/layout/footer";
import { Nav } from "../src/components/landing/nav";
import { Footer as LandingFooter } from "../src/components/landing/footer";
import { MarketingFooter } from "../src/components/marketing/marketing-footer";

describe("Documentation Cross-Linking Suite (Task 179)", () => {
  it("Dashboard footer renders outward link to developer documentation", () => {
    const html = renderToString(React.createElement(DashboardFooter));
    expect(html).toContain('data-testid="dashboard-footer"');
    expect(html).toContain('data-testid="footer-docs-link"');
    expect(html).toContain("Documentation");
    expect(html).toContain("https://docs.devorbit.com");
    expect(html).toContain("/developers/api");
    expect(html).toContain("/status");
  });

  it("Landing navigation header links to docs", () => {
    const html = renderToString(React.createElement(Nav));
    expect(html).toContain("Docs");
    expect(html).toContain("https://docs.devorbit.com");
  });

  it("Landing page footer links to docs", () => {
    const html = renderToString(React.createElement(LandingFooter));
    expect(html).toContain("Documentation");
    expect(html).toContain("https://docs.devorbit.com");
  });

  it("Marketing footer links to docs under Developers section", () => {
    const html = renderToString(React.createElement(MarketingFooter));
    expect(html).toContain("Documentation");
    expect(html).toContain("https://docs.devorbit.com");
    expect(html).toContain("REST API Reference");
  });
});
