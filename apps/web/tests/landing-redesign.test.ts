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
    // StaggerLine emits one span per word, so the headline is only contiguous
    // per-word in SSR output — assert the words, not the joined sentence.
    for (const w of ["AI", "agents", "write", "code."]) {
      expect(html).toContain(`>${w}</span>`);
    }
    expect(html).toContain("Your team writes the rules");
    // The period is a separate amber span, so the sentence is not contiguous
    // in SSR output. Assert the punctuation device too.
    expect(html).toMatch(/not-italic">\.<\/span>/);
    expect(html).toContain("Start building");
    expect(html).toContain("Watch the governance loop");
    expect(html).toContain('href="/sign-in"');
    expect(html).toContain('href="/developers"');
  });
});

describe("landing full page", () => {
  it("home renders nav hero footer", async () => {
    const { default: HomePage } = await import("../src/app/page");
    const html = renderToString(React.createElement(HomePage));
    for (const s of ["code.", "Your team writes the rules", "Start building"]) {
      expect(html).toContain(s);
    }
  });
});
