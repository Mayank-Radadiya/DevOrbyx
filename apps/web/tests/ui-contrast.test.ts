import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { buttonVariants } from "@/components/ui/button";
import { badgeVariants } from "@/components/ui/badge";

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

const stylesheet = postcss.parse(css);

function declarations(selector: string) {
  const tokens: Record<string, string> = {};
  for (const node of stylesheet.nodes) {
    if (
      (node.type === "rule" && node.selectors.includes(selector)) ||
      (node.type === "atrule" && node.name === selector)
    ) {
      node.walkDecls(/^--/, ({ prop, value }) => {
        tokens[prop.slice(2)] = value;
      });
    }
  }
  return tokens;
}

// WCAG 2.1 sRGB relative luminance. Never round before the threshold check.
function luminance(hex: string) {
  if (!/^#[\da-f]{6}$/i.test(hex)) throw new Error(`Expected sRGB token, got ${hex}`);
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const s = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const buttons = {
  default: ["primary-foreground", "primary"],
  secondary: ["secondary-foreground", "secondary"],
  destructive: ["destructive-foreground", "destructive"],
  "destructive-outline": ["destructive", "background"],
  outline: ["foreground", "background"],
  ghost: ["foreground", "transparent"],
  link: ["primary", "transparent"],
} as const;
const badges = {
  default: buttons.default,
  secondary: buttons.secondary,
  outline: buttons.outline,
  destructive: buttons.destructive,
  error: ["danger", "surface"],
  success: ["success", "surface"],
  warning: ["warning", "surface"],
  info: ["info-foreground", "surface"],
} as const;

for (const mode of ["light", "dark"]) {
  const tokens = {
    ...declarations(":root"),
    ...(mode === "dark" && declarations(".dark")),
    ...declarations("theme"),
  };
  function color(name: string): number {
    let value = tokens[name.startsWith("--") ? name.slice(2) : "color-" + name];
    for (let i = 0; i < 8; i++) {
      const alias = value?.match(/^var\(--([\w-]+)\)$/);
      if (!alias) break;
      value = tokens[alias[1]];
    }
    return luminance(value);
  }

  function check(fg: string, bg: string, minimum = 4.5) {
    const a = color(fg);
    const b = color(bg);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio, `${mode}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(minimum);
  }

  function checkVariant(classes: string, [fg, bg]: readonly [string, string]) {
    const utilities = classes.split(" ");
    expect(utilities).toContain("text-" + fg);
    expect(utilities).toContain("bg-" + bg);
    expect(utilities).toContain("focus-visible:ring-2");
    expect(utilities).toContain("focus-visible:ring-ring");
    if (bg !== "transparent") {
      expect(utilities.some((name) => /^border-(?!transparent)/.test(name))).toBe(true);
    }
    for (const surface of bg === "transparent" ? ["background", "surface"] : [bg]) {
      check(fg, surface);
    }
    for (const utility of utilities) {
      if (utility === "disabled:bg-muted") {
        expect(utilities).toContain("disabled:not-data-loading:text-muted-foreground");
        expect(utilities).toContain("*:data-[slot=button-loading-indicator]:text-muted-foreground");
        check("muted-foreground", "muted");
        continue;
      }
      const border = utility.match(/(?:^|:)border-([\w/-]+)$/);
      if (border && border[1] !== "transparent") {
        check(border[1], "background", 3);
        check(border[1], "surface", 3);
      }
      const fill = utility.match(/:bg-([\w/-]+)$/);
      if (fill) check(fg, fill[1]);
    }
  }

  describe(mode + " WCAG contrast", () => {
    test("design accent with on-accent and focus on both surfaces", () => {
      check("--on-accent", "--accent");
      check("--accent-foreground", "--accent");
      check("on-accent", "primary");
      check("on-accent", "ring");
      check("text", "bg");
      check("text-muted", "surface");
    });
    for (const pair of [
      "primary",
      "secondary",
      "accent",
      "destructive",
      "muted",
      "card",
      "popover",
      "sidebar",
      "sidebar-primary",
      "sidebar-accent",
      "info",
      "warning",
      "success",
    ]) {
      test(pair + " foreground", () => check(pair + "-foreground", pair));
    }
    for (const bg of ["background", "surface"]) {
      test("text, states and controls on " + bg, () => {
        for (const fg of [
          "foreground",
          "muted-foreground",
          "primary",
          "destructive",
          "success",
          "warning",
          "info-foreground",
        ])
          check(fg, bg);
        for (const fg of ["input", "border-control", "ring", "sidebar-ring"]) check(fg, bg, 3);
      });
    }
    for (const variant of Object.keys(buttons) as (keyof typeof buttons)[]) {
      test("button " + variant, () => {
        const classes = buttonVariants({ variant });
        expect(classes.split(" ")).toContain("disabled:bg-muted");
        checkVariant(classes, buttons[variant]);
      });
    }
    for (const variant of Object.keys(badges) as (keyof typeof badges)[]) {
      test("badge " + variant, () => checkVariant(badgeVariants({ variant }), badges[variant]));
    }
  });
}
