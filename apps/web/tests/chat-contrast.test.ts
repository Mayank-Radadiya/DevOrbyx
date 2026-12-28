import { describe, expect, it } from "bun:test";

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

describe("Repository chat token contrast", () => {
  it.each([":root", ".dark"])("meets WCAG contrast in %s", async (theme) => {
    const css = await Bun.file(new URL("../src/app/globals.css", import.meta.url)).text();
    const declarations = css.split(`\n${theme} {`)[1]?.split("}")[0] ?? "";
    const tokens = new Map(
      Array.from(declarations.matchAll(/--([\w-]+): (#[a-f\d]{6});/gi), ([, token, hex]) => [
        token,
        hex,
      ])
    );

    // Chat text, syntax spans, status, links and buttons use solid theme colors.
    const textPairs = [
      ["text", "bg"],
      ["text", "surface"],
      ["text-muted", "bg"],
      ["text-muted", "surface"],
      ["on-accent", "accent"],
      ["accent", "bg"],
      ["accent", "surface"],
      ["danger", "bg"],
      ["danger", "surface"],
      ["success", "bg"],
      ["success", "surface"],
      ["warning", "bg"],
    ];
    const controlPairs = [
      ["border-control", "bg"],
      ["border-control", "surface"],
      ["accent", "bg"],
      ["accent", "surface"],
    ];

    for (const [pairs, minimum] of [
      [textPairs, 4.5],
      [controlPairs, 3],
    ] as const) {
      for (const [foreground, background] of pairs) {
        const a = luminance(tokens.get(foreground) ?? "");
        const b = luminance(tokens.get(background) ?? "");
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        expect(ratio, `${foreground} on ${background} in ${theme}`).toBeGreaterThanOrEqual(minimum);
      }
    }
  });
});
