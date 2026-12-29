import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import DataError from "../src/app/dashboard/[slug]/settings/data/error";
import DataLoading from "../src/app/dashboard/[slug]/settings/data/loading";
import GitHubError from "../src/app/dashboard/[slug]/settings/github/error";
import GitHubLoading from "../src/app/dashboard/[slug]/settings/github/loading";
import GuardrailsError from "../src/app/dashboard/[slug]/settings/guardrails/error";
import GuardrailsLoading from "../src/app/dashboard/[slug]/settings/guardrails/loading";

describe("Remaining settings route states", () => {
  it.each([
    ["Data &amp; Retention", "Data &amp; retention", DataLoading, DataError],
    ["GitHub App Integration", "GitHub App integration", GitHubLoading, GitHubError],
    ["Custom AI Guardrails", "AI guardrails", GuardrailsLoading, GuardrailsError],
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

describe("Remaining settings token contrast", () => {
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
    expect(contrast("bg", "danger")).toBeGreaterThanOrEqual(4.5);
  });
});
