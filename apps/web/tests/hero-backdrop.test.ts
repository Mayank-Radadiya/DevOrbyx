import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { Hero } from "../src/components/landing/hero";
import { Nav } from "../src/components/landing/nav";

describe("landing hero artwork and motion", () => {
  const html = renderToString(createElement(Hero));

  it("links the developer CTA to the API reference", () => {
    expect(html).toMatch(/<a\b[^>]*href="\/developers\/api"[^>]*>Watch the governance loop/);
  });

  it("reserves space for the decorative AVIF and JPEG without putting text over the image", () => {
    expect(html).toMatch(/<picture\b[^>]*aria-hidden="true"[^>]*aspect-\[16\/9\]/);
    expect(html).toMatch(/<source\b[^>]*srcSet="\/images\/hero-beams\.avif"/i);
    expect(html).toMatch(/<img\b(?=[^>]*src="\/images\/hero-beams\.jpg")(?=[^>]*alt="")[^>]*>/);
    expect(html.indexOf("Watch the governance loop")).toBeLessThan(html.indexOf("<picture"));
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

  it("keeps focused navigation visible and scopes scroll motion to motion-safe", () => {
    const nav = renderToString(createElement(Nav));
    expect(nav).toContain("focus-within:translate-y-0");
    expect(nav).toContain("motion-safe:transition-transform");
    expect(nav).not.toContain("hero-shimmer");
    expect(nav).not.toContain('style="opacity:0');
  });
});
