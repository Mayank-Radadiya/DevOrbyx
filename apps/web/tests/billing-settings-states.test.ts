import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import BillingError from "../src/app/dashboard/[slug]/settings/billing/error";
import BillingLoading from "../src/app/dashboard/[slug]/settings/billing/loading";
import BudgetsError from "../src/app/dashboard/[slug]/settings/budgets/error";
import BudgetsLoading from "../src/app/dashboard/[slug]/settings/budgets/loading";
import CostsError from "../src/app/dashboard/[slug]/settings/costs/error";
import CostsLoading from "../src/app/dashboard/[slug]/settings/costs/loading";

describe("Billing settings route states", () => {
  it.each([
    ["Billing &amp; Subscription", "Billing &amp; subscription", BillingLoading, BillingError],
    ["Budget caps", "Budget caps", BudgetsLoading, BudgetsError],
    ["LLM spend", "LLM spend", CostsLoading, CostsError],
  ] as const)(
    "%s keeps a single heading in the loading and error states",
    (title, errorTitle, Loading, Error) => {
      const loading = renderToString(createElement(Loading));
      const error = renderToString(createElement(Error, { retry: () => undefined }));
      for (const html of [loading, error]) {
        expect(html).not.toMatch(/<main[ >]/);
        expect(html.match(/<h1[ >]/g)).toHaveLength(1);
      }
      expect(loading).toContain(`>${title}</h1>`);
      expect(error).toContain(`>${errorTitle}</h1>`);
      expect(loading).toContain('role="status"');
      expect(loading).toContain('data-slot="skeleton"');
      expect(loading).toContain("[&amp;_[data-slot=skeleton]]:animate-none");
      expect(error).toContain('role="alert"');
      expect(error).toContain(">Try again</button>");
      expect(error).toContain("focus-visible:ring-ring");
    }
  );
});

function luminance(hex: string) {
  const channels = hex.match(/[a-f\d]{2}/gi) ?? [];
  expect(channels).toHaveLength(3);
  return channels.reduce((sum, channel, index) => {
    const srgb = Number.parseInt(channel, 16) / 255;
    const linear = srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);
}

describe("Billing settings token contrast", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

  it.each([":root", ".dark"])("meets text and control contrast in %s", (selector) => {
    const palette = css.split(`${selector} {`)[1]?.split("}")[0] ?? "";
    const token = (name: string) =>
      palette.match(new RegExp(`--${name}: #([a-f0-9]{6});`, "i"))?.[1] ?? "";
    const contrast = (fg: string, bg: string) => {
      const a = luminance(token(fg));
      const b = luminance(token(bg));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };

    for (const background of ["bg", "surface"]) {
      for (const foreground of ["text", "text-muted", "accent", "success", "danger", "warning"]) {
        expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
      for (const foreground of ["border-control", "accent", "success", "danger", "warning"]) {
        expect(contrast(foreground, background)).toBeGreaterThanOrEqual(3);
      }
    }
    expect(contrast("on-accent", "accent")).toBeGreaterThanOrEqual(4.5);
  });
});
