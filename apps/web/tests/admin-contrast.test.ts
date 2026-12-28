import { expect, test } from "bun:test";

const css = await Bun.file(new URL("../src/app/globals.css", import.meta.url)).text();

function luminance(hex: string) {
  const [red, green, blue] = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

for (const [mode, selector] of [
  ["light", ":root"],
  ["dark", ".dark"],
] as const) {
  test(`admin text, status, controls, and focus indicators meet contrast in ${mode}`, () => {
    const start = css.indexOf(`${selector} {`);
    const block = css.slice(start, css.indexOf("\n}", start));
    const tokens = new Map(
      Array.from(block.matchAll(/--([a-z-]+): #([a-f0-9]{6});/gi), ([, name, hex]) => [name, hex])
    );
    const pairs = [
      ["text", "bg", 4.5],
      ["text", "surface", 4.5],
      ["text-muted", "bg", 4.5],
      ["text-muted", "surface", 4.5],
      ["on-accent", "accent", 4.5],
      ["danger", "bg", 4.5],
      ["danger", "surface", 4.5],
      ["success", "surface", 4.5],
      ["warning", "surface", 4.5],
      ["border-control", "bg", 3],
      ["border-control", "surface", 3],
      ["accent", "bg", 3],
      ["accent", "surface", 3],
    ] as const;

    for (const [foreground, background, minimum] of pairs) {
      const values = [foreground, background].map((name) => {
        const token = tokens.get(name);
        if (!token) throw new Error(`Missing ${mode} token ${name}`);
        return luminance(token);
      });
      const contrast = (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
      expect(contrast, `${foreground} on ${background} in ${mode}`).toBeGreaterThanOrEqual(minimum);
    }
  });
}
