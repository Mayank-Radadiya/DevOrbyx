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

describe("landing proof sections", () => {
  it("logo strip and features render", async () => {
    const { LogoStrip } = await import("../src/components/landing/logo-strip");
    const { Features } = await import("../src/components/landing/features");
    expect(renderToString(React.createElement(LogoStrip))).toContain(
      "trusted by engineering leads"
    );
    const f = renderToString(React.createElement(Features));
    expect(f).toContain("No-Go Zones");
    expect(f).toContain("Spend caps");
    expect(f).toContain("Blast-radius limits");
    expect(f).toContain("Audit log");
  });
});

describe("landing how and demo", () => {
  it("renders steps and demo", async () => {
    const { HowItWorks } = await import("../src/components/landing/how-it-works");
    const { LiveDemo } = await import("../src/components/landing/live-demo");
    const h = renderToString(React.createElement(HowItWorks));
    expect(h).toContain("Connect");
    expect(h).toContain("Set policy");
    expect(h).toContain("Agents work");
    expect(h).toContain("Review");
    expect(renderToString(React.createElement(LiveDemo))).toContain("policy engine");
  });
});

describe("landing full page", () => {
  it("home renders all sections", async () => {
    const { default: HomePage } = await import("../src/app/page");
    const html = renderToString(React.createElement(HomePage));
    for (const s of [
      "Give agents",
      "No-Go Zones",
      "Connect",
      "policy engine",
      "Pricing",
      "Questions",
      "Start governed",
    ]) {
      expect(html).toContain(s);
    }
  });
});
