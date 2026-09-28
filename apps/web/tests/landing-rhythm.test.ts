import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { readdir } from "node:fs/promises";

/**
 * Locks the landing page's rhythm system in place.
 *
 * The section entrance animation was previously hand-rolled in nine files. It
 * drifted (four variants, three offsets, two viewport margins) and every
 * section used the same 0.7s / 24px / blur / 0.08s stagger, so no amount of
 * rearrangement could stop the page reading as a metronome. These assertions
 * exist so a future edit cannot quietly put that back.
 */

const LANDING_DIR = new URL("../src/components/landing/", import.meta.url);

const SECTION_FILES = [
  "credibility-bar.tsx",
  "problem-framing.tsx",
  "core-mechanics.tsx",
  "governance-loop.tsx",
  "policy-showcase.tsx",
  "differentiation-v2.tsx",
  "social-proof.tsx",
  "pricing-section.tsx",
  "faq-section.tsx",
  "final-cta-section.tsx",
];

const readSection = (name: string) => readFile(new URL(name, LANDING_DIR), "utf8");

describe("landing elevation system", () => {
  it("defines the quiet-band ground and maps it to a utility", async () => {
    const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");

    expect(css).toMatch(/--ink-sunk:\s*oklch\(/);
    // Without the @theme mapping there is no `bg-ink-sunk` utility and every
    // sunk section silently falls back to transparent.
    expect(css).toContain("--color-ink-sunk: var(--ink-sunk);");
  });

  it("keeps the quiet band darker than the page ground", async () => {
    const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");
    const lightness = (token: string) => {
      const match = css.match(new RegExp(`${token}:\\s*oklch\\(([\\d.]+)`));
      if (!match) throw new Error(`${token} is not an oklch token`);
      return Number(match[1]);
    };

    expect(lightness("--ink-sunk")).toBeLessThan(lightness("--ink"));
  });

  it("publishes a type ramp instead of ad-hoc pixel sizes", async () => {
    const css = await readFile(new URL("../src/app/globals.css", import.meta.url), "utf8");

    for (const step of ["eyebrow", "caption", "body", "lede", "title"]) {
      expect(css).toContain(`--text-${step}:`);
    }
  });

  it("does not leave a hand-rolled enter() in any landing section", async () => {
    const present = await readdir(LANDING_DIR);
    const offenders: string[] = [];

    for (const name of present) {
      if (!name.endsWith(".tsx")) continue;
      const source = await readFile(new URL(name, LANDING_DIR), "utf8");
      if (/const enter\s*=/.test(source)) offenders.push(name);
    }

    expect(offenders).toEqual([]);
  });

  it("routes every section through the shared motion hook", async () => {
    for (const name of SECTION_FILES) {
      // credibility-bar is a static stat rail with no entrance animation.
      if (name === "credibility-bar.tsx") continue;
      expect(await readSection(name)).toContain("useSectionEnter");
    }
  });

  it("alternates the section grounds so no two quiet bands are adjacent", async () => {
    const order = [
      "problem-framing.tsx",
      "core-mechanics.tsx",
      "governance-loop.tsx",
      "policy-showcase.tsx",
      "differentiation-v2.tsx",
      "social-proof.tsx",
      "pricing-section.tsx",
      "faq-section.tsx",
      "final-cta-section.tsx",
    ];
    const sunk: boolean[] = [];

    for (const name of order) {
      sunk.push((await readSection(name)).includes("bg-ink-sunk"));
    }

    // Both a start and an end on the ground ground, and no back-to-back band.
    expect(sunk[0]).toBe(true);
    expect(sunk[sunk.length - 1]).toBe(false);
    for (let i = 1; i < sunk.length; i++) {
      expect(sunk[i] && sunk[i - 1]).toBe(false);
    }
  });

  it("clears the fixed nav on every anchor target", async () => {
    // The nav is fixed at h-16 + pt-3, so without scroll-mt an anchor jump
    // lands the heading underneath it.
    for (const [name, id] of [
      ["core-mechanics.tsx", "features"],
      ["governance-loop.tsx", "how-it-works"],
      ["pricing-section.tsx", "pricing"],
      ["faq-section.tsx", "faq"],
    ] as const) {
      const source = await readSection(name);
      expect(source).toContain(`id="${id}"`);
      expect(source).toMatch(/scroll-mt-/);
    }
  });
});
