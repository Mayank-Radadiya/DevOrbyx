import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { Reveal } from "../src/components/landing/reveal";
import { SmoothScroll } from "../src/components/landing/smooth-scroll";
import { Nav } from "../src/components/landing/nav";
import { Footer } from "../src/components/landing/footer";

describe("landing foundation", () => {
  it("Reveal renders children", () => {
    const html = renderToString(React.createElement(Reveal, null, "hello"));
    expect(html).toContain("hello");
  });
  it("SmoothScroll renders children", () => {
    const html = renderToString(React.createElement(SmoothScroll, null, "body"));
    expect(html).toContain("body");
  });
});

describe("landing nav footer", () => {
  it("Nav has product links and start governed CTA", () => {
    const html = renderToString(React.createElement(Nav));
    expect(html).toContain('href="/sign-in"');
    expect(html).toContain("Start governed");
    expect(html).toContain("How it works");
  });
  it("Footer has legal and status", () => {
    const html = renderToString(React.createElement(Footer));
    expect(html).toContain('href="/legal/privacy"');
    expect(html).toContain('href="/status"');
  });
});

describe("landing hero polish", () => {
  it("hero keeps governance copy and CTAs", async () => {
    const { Hero } = await import("../src/components/landing/hero");
    const html = renderToString(React.createElement(Hero));
    expect(html).toContain("Give agents");
    expect(html).toContain("Not the keys.");
    expect(html).toContain("Start governed");
    expect(html).toContain("scroll");
  });
});
