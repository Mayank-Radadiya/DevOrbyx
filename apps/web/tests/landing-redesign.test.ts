import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { Reveal } from "../src/components/landing/reveal";
import { Nav } from "../src/components/landing/nav";
import { Footer } from "../src/components/landing/footer";

describe("landing foundation", () => {
  it("Reveal renders children", () => {
    const html = renderToString(React.createElement(Reveal, null, "hello"));
    expect(html).toContain("hello");
  });
});

describe("landing nav footer", () => {
  it("Nav has platform links and start building CTA", () => {
    const html = renderToString(React.createElement(Nav));
    expect(html).toContain('href="/sign-in"');
    expect(html).toContain("Start building");
    expect(html).toContain("Pricing");
  });
  it("Footer has legal and status", () => {
    const html = renderToString(React.createElement(Footer));
    expect(html).toContain('href="/legal/privacy"');
    expect(html).toContain('href="/status"');
  });
});

describe("landing hero", () => {
  it("hero keeps platform copy and CTAs", async () => {
    const { Hero } = await import("../src/components/landing/hero");
    const html = renderToString(React.createElement(Hero));
    expect(html).toContain("Ship");
    expect(html).toContain("software");
    expect(html).toContain("with");
    expect(html).toContain("agents");
    expect(html).toContain("kept on rails.");
    expect(html).toContain("Start building");
    expect(html).toContain("See how it works");
  });
});

describe("landing full page", () => {
  it("home renders nav hero footer", async () => {
    const { default: HomePage } = await import("../src/app/page");
    const html = renderToString(React.createElement(HomePage));
    for (const s of ["Ship", "software", "Reviews", "Guardrails", "Analytics", "Start building"]) {
      expect(html).toContain(s);
    }
  });
});
