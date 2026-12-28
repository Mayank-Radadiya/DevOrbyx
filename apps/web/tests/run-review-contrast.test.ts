import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import postcss from "postcss";

const stylesheet = postcss.parse(
  readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8")
);
const activityStyles = postcss.parse(
  readFileSync(
    new URL("../src/components/repos/run-review-activity.module.css", import.meta.url),
    "utf8"
  )
);

/** Relative luminance of a six-digit sRGB token. */
function luminance(hex: string) {
  expect(hex).toMatch(/^#[\da-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("activity colors resolve through the workspace design tokens", () => {
  activityStyles.walkDecls(/^(?:background-color|color|border-color)$/, ({ value }) => {
    expect(value).toMatch(/^var\(--(?:text|text-muted|success|surface|border)\)$/);
  });
});

test.each([
  ["light", ":root"],
  ["dark", ".dark"],
])("run review meets WCAG text and control contrast in the %s theme", (_, selector) => {
  const tokens = new Map<string, string>();
  stylesheet.walkRules(selector, (rule) => {
    rule.walkDecls(/^--/, ({ prop, value }) => {
      tokens.set(prop, value);
    });
  });

  function expectContrast(foreground: string, background: string, minimum: number) {
    const a = luminance(tokens.get(`--${foreground}`) ?? "");
    const b = luminance(tokens.get(`--${background}`) ?? "");
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio, `${foreground} on ${background}`).toBeGreaterThanOrEqual(minimum);
  }

  expectContrast("on-accent", "accent", 4.5);
  for (const background of ["bg", "surface"]) {
    for (const foreground of ["text", "text-muted", "accent", "success", "warning", "danger"]) {
      expectContrast(foreground, background, 4.5);
    }
    for (const control of ["border-control", "accent", "success", "text-muted"]) {
      expectContrast(control, background, 3);
    }
  }
});
