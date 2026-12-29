import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { Hero } from "../src/components/landing/hero";
import { Nav } from "../src/components/landing/nav";

describe("landing hero inspector and motion", () => {
  const html = renderToString(createElement(Hero));

  it("links Watch to the on-page governance loop", () => {
    expect(html).toMatch(/<a\b[^>]*href="#how-it-works"[^>]*>Watch the governance loop/);
  });

  it("renders the synthetic Run Track beside the copy in place of the beam artwork", () => {
    expect(html).toContain("Synthetic preview · One workspace");
    expect(html).toContain('aria-label="Simulated run track"');
    expect(html).toContain('aria-label="Run stages"');
    expect(html).toContain("Simulation scenario");
    expect(html.match(/type="radio"/g)).toHaveLength(4);
    for (const label of ["Safe change", "No-Go Zone", "Over budget", "Diff drift"]) {
      expect(html).toContain(label);
    }
    for (const stage of [
      "Trigger",
      "Draft Plan",
      "Gate 1 Intent",
      "Approval",
      "Sandbox",
      "Gate 2 Outcome",
      "PR Created",
    ]) {
      expect(html).toContain(stage);
    }
    expect(html.indexOf("Watch the governance loop")).toBeLessThan(
      html.indexOf("Synthetic preview")
    );
    expect(html).not.toMatch(/<picture\b|hero-beams\.(?:avif|jpg)/);
    expect(html).not.toContain('style="opacity:0');
  });

  it("does not load animation code or attach idle animation classes to the hero", async () => {
    const source = await readFile(
      new URL("../src/components/landing/hero.tsx", import.meta.url),
      "utf8"
    );
    expect(source).not.toMatch(
      /motion\/react|IntersectionObserver|animate-|hero-(?:photo|sheen|shimmer)/
    );
  });

  it("keeps navigation visible at the top with an explicit keyboard focus indicator", () => {
    const nav = renderToString(createElement(Nav));
    expect(nav).toMatch(/<header\b[^>]*class="[^"]*sticky top-0/);
    expect(nav).toContain("focus-visible:ring-ring");
    expect(nav).not.toContain("translate-y");
    const header = nav.match(/<header\b[^>]*>/)?.[0] ?? "";
    expect(header).not.toContain("transition-transform");
    const cta = nav.match(/<a\b[^>]*>Start building<\/a>/)?.[0] ?? "";
    expect(cta).toContain("motion-safe:transition-transform");
    expect(cta).toContain("motion-safe:active:scale-");
    expect(nav).not.toMatch(/(?<!motion-safe:)transition-transform/);
    expect(nav).not.toContain("hero-shimmer");
    expect(nav).not.toContain('style="opacity:0');
  });
});
