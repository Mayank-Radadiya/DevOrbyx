import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";

describe("hero backdrop motion gate", () => {
  it("links the developer CTA to the API reference", async () => {
    const { Hero } = await import("../src/components/landing/hero");
    const html = renderToString(React.createElement(Hero));

    expect(html).toMatch(/<a\b[^>]*href="\/developers\/api"[^>]*>Watch the governance loop/);
  });

  it("wires the pause hook onto the hero section", async () => {
    const { Hero } = await import("../src/components/landing/hero");
    const html = renderToString(React.createElement(Hero));

    // globals.css keys animation-play-state off these two.
    expect(html).toContain("hero-motion");
    expect(html).toContain('data-paused="false"');
  });

  it("pauses every animated backdrop layer under [data-paused=true]", async () => {
    const { readFile } = await import("node:fs/promises");
    const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");

    const rule = css.slice(css.indexOf('.hero-motion[data-paused="true"]'));
    const block = rule.slice(0, rule.indexOf("}"));

    for (const layer of ["hero-photo", "hero-sheen", "hero-shimmer"]) {
      expect(block).toContain(layer);
    }
    expect(block).toContain("animation-play-state: paused");
  });

  it("leaves the shimmer class intact for the nav, which shares it", async () => {
    const { readFile } = await import("node:fs/promises");
    const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");
    const { Nav } = await import("../src/components/landing/nav");

    expect(css).toContain(".hero-shimmer {");
    expect(renderToString(React.createElement(Nav))).toContain("hero-shimmer");
  });
});
