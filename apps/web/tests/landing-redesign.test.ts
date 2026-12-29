import { describe, expect, it } from "bun:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { Nav } from "../src/components/landing/nav";
import { Footer } from "../src/components/landing/footer";
import { Hero } from "../src/components/landing/hero";
import HomePage from "../src/app/page";

describe("landing nav and footer", () => {
  it("keeps the platform destinations and names the mobile menu control", () => {
    const html = renderToString(createElement(Nav));
    for (const [href, label] of [
      ["/sign-in", "Start building"],
      ["/#how-it-works", "How it works"],
      ["/explore", "Explore"],
      ["/pricing", "Pricing"],
      ["/developers/api", "Developers"],
      ["/status", "Status"],
    ]) {
      expect(html).toContain(`href="${href}"`);
      expect(html).toContain(label);
    }
    expect(html).toMatch(/<button\b[^>]*aria-label="Open menu"/);
    expect(html).toContain('aria-label="DevOrbyx home"');
  });

  it("keeps the legal and status destinations and omits retired public links", () => {
    const html = renderToString(createElement(Footer));
    expect(html).toContain('href="/legal/privacy"');
    expect(html).toContain('href="/legal/terms"');
    expect(html).toContain('href="/status"');
    expect(html).not.toMatch(/href="(?:https:\/\/(?:github|twitter)\.com|\/#architecture)/);
  });
});

describe("landing hero", () => {
  it("renders the complete headline and keeps both CTA destinations", () => {
    const html = renderToString(createElement(Hero));
    const heading = html.match(/<h1\b[^>]*>(.*?)<\/h1>/)?.[1].replace(/<[^>]*>/g, "");
    expect(heading).toBe("AI agents write code. Your team writes the rules.");
    expect(html).toMatch(/<a\b[^>]*href="\/sign-in"[^>]*>Start building/);
    expect(html).toMatch(/<a\b[^>]*href="#how-it-works"[^>]*>Watch the governance loop/);
    expect(renderToString(createElement(HomePage))).toContain('id="how-it-works"');
  });
});

describe("landing full page", () => {
  const html = renderToString(createElement(HomePage));

  it("renders one top-level heading before the section headings", () => {
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html.indexOf("<h1")).toBeLessThan(html.indexOf("<h2"));
    const headings = [...html.matchAll(/<h([1-6])\b/g)].map((match) => Number(match[1]));
    expect(headings[0]).toBe(1);
    for (let i = 1; i < headings.length; i++) {
      expect(headings[i]).toBeLessThanOrEqual(headings[i - 1] + 1);
    }
  });

  it("keeps landing plan links paired with their existing action labels", () => {
    expect(html).toMatch(/<a\b[^>]*href="\/sign-in\?plan=pro"[^>]*>Start 14-day trial/);
    expect(html).toMatch(/<a\b[^>]*href="\/sign-in\?plan=free"[^>]*>Connect a repo/);
    expect(html).toMatch(/<a\b[^>]*href="mailto:eng@devorbyx\.io"[^>]*>Talk to engineering/);
  });

  it("renders all five independently operable FAQ disclosures, initially closed", () => {
    const items = [...html.matchAll(/<details\b([^>]*)><summary\b[^>]*>([^<]*)/g)];
    expect(items.map((item) => item[2])).toEqual([
      "Does DevOrbyx replace my coding agent?",
      "How fast can I start?",
      "What happens if an agent exceeds its budget?",
      "Can outside contributors use AI on my repo?",
      "Do you train on my code?",
    ]);
    for (const [, attributes] of items) {
      expect(attributes).not.toMatch(/\s(?:open|name)(?:=|\s|$)/);
    }
  });

  it("keeps the two waitlist forms and their labelled email inputs", () => {
    expect(html.match(/<form\b[^>]*data-testid="waitlist-form"/g)).toHaveLength(2);
    expect(html.match(/<input\b[^>]*aria-label="Email address"/g)).toHaveLength(2);
    expect(html.match(/>Join waitlist</g)).toHaveLength(2);
  });
});
