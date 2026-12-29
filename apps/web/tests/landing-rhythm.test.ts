import { describe, expect, it } from "bun:test";
import { readFile, readdir } from "node:fs/promises";

const LANDING_DIR = new URL("../src/components/landing/", import.meta.url);
const APP_DIR = new URL("../src/app/", import.meta.url);
const readSection = (name: string) => readFile(new URL(name, LANDING_DIR), "utf8");

describe("landing design tokens and rhythm", () => {
  it("publishes the shared background, surface, and type scales", async () => {
    const css = await readFile(new URL("globals.css", APP_DIR), "utf8");
    expect(css).toContain("--color-bg: var(--bg);");
    expect(css).toContain("--color-surface: var(--surface);");
    for (const step of ["eyebrow", "caption", "body", "lede", "title", "ui", "display"]) {
      expect(css).toContain(`--text-${step}:`);
    }
  });

  it("uses semantic color tokens without raw colors or fixed dark palette classes", async () => {
    const files = (await readdir(LANDING_DIR)).filter((name) => name.endsWith(".tsx"));
    const components = await Promise.all(files.map(readSection));
    const page = await readFile(new URL("page.tsx", APP_DIR), "utf8");

    for (const [index, source] of [...components, page].entries()) {
      const file = files[index] ?? "app/page.tsx";
      expect(source, file).not.toMatch(/#[\da-f]{3,8}\b|\b(?:rgba?|oklch|hsla?)\(/i);
      expect(source, file).not.toMatch(
        /(?:bg|text|border|divide|ring)-(?:ink|signal-|white|black|amber-|emerald-|red-|indigo-)/
      );
    }
  });

  it("renders static section content without scroll-entry hooks or timer-driven effects", async () => {
    for (const name of await readdir(LANDING_DIR)) {
      if (!name.endsWith(".tsx")) continue;
      const source = await readSection(name);
      expect(source, name).not.toMatch(
        /useSectionEnter|whileInView|setInterval|requestAnimationFrame/
      );
    }
  });

  it("alternates inset surface bands in the section order", async () => {
    const bands = [
      ["problem-framing.tsx", "bg-surface"],
      ["core-mechanics.tsx", "bg-bg"],
      ["governance-loop.tsx", "bg-surface"],
      ["policy-showcase.tsx", "bg-bg"],
      ["differentiation-v2.tsx", "bg-surface"],
      ["social-proof.tsx", "bg-bg"],
      ["pricing-section.tsx", "bg-surface"],
      ["faq-section.tsx", "bg-bg"],
      ["final-cta-section.tsx", "bg-bg"],
    ];
    for (const [name, ground] of bands) {
      expect(await readSection(name)).toMatch(new RegExp(`<section[^>]*\\b${ground}\\b`));
    }
  });

  it("clears the fixed nav on every anchor target and keeps FAQ focus inside the row", async () => {
    for (const [name, id] of [
      ["core-mechanics.tsx", "features"],
      ["governance-loop.tsx", "how-it-works"],
      ["pricing-section.tsx", "pricing"],
      ["faq-section.tsx", "faq"],
    ]) {
      expect(await readSection(name)).toMatch(new RegExp(`<section[^>]*id="${id}"[^>]*scroll-mt-`));
    }
    expect(await readSection("faq-section.tsx")).toContain("focus-visible:outline-offset-[-2px]");
  });
});
