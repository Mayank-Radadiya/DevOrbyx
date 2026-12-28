import { expect, it } from "bun:test";

const css = await Bun.file(new URL("../src/app/globals.css", import.meta.url)).text();

function luminance(hex: string) {
  const channels = [0, 2, 4].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

for (const [theme, selector] of [
  ["light", ":root"],
  ["dark", ".dark"],
] as const) {
  it(`meets contrast thresholds for repo connect in ${theme} mode`, () => {
    const themeStart = css.indexOf(`${selector} {`);
    const themeBlock = css.slice(themeStart, css.indexOf("\n}", themeStart));
    const tokens = new Map(
      [...themeBlock.matchAll(/--([a-z-]+): #([a-f0-9]{6});/gi)].map(([, key, hex]) => [key, hex])
    );
    const pairs = [
      ["text", "bg", 4.5],
      ["text", "surface", 4.5],
      ["text-muted", "bg", 4.5],
      ["text-muted", "surface", 4.5],
      ["on-accent", "accent", 4.5],
      ["accent", "bg", 4.5],
      ["accent", "surface", 4.5],
      ["danger", "bg", 4.5],
      ["danger", "surface", 4.5],
      ["success", "bg", 4.5],
      ["success", "surface", 4.5],
      ["warning", "surface", 4.5],
      ["border-control", "bg", 3],
      ["border-control", "surface", 3],
    ] as const;

    for (const [foreground, background, minimum] of pairs) {
      const colors = [foreground, background].map((token) => {
        const hex = tokens.get(token);
        if (!hex) throw new Error(`Missing ${theme} color token ${token}`);
        return luminance(hex);
      });
      const ratio = (Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05);
      expect(ratio, `${foreground} against ${background} in ${theme}`).toBeGreaterThanOrEqual(
        minimum
      );
    }
  });
}
