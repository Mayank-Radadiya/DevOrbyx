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

type Rgb = readonly [red: number, green: number, blue: number];

function mix(first: Rgb, second: Rgb, weight: number): Rgb {
  const channel = (index: 0 | 1 | 2) => first[index] * weight + second[index] * (1 - weight);
  return [channel(0), channel(1), channel(2)];
}

// WCAG 2.1 sRGB relative luminance. Never round before the threshold check.
function luminance(rgb: Rgb) {
  const [r, g, b] = rgb.map((s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const buttons = {
  default: ["bg", "text", "transparent"],
  secondary: ["text", "surface", "hairline"],
  destructive: ["bg", "danger", "transparent"],
  "destructive-outline": ["danger", "bg", "hairline"],
  outline: ["text", "bg", "hairline"],
  ghost: ["text", "transparent", "transparent"],
  link: ["primary", "transparent", "transparent"],
} as const;

const badges = {
  default: ["primary", "tint-accent", "transparent"],
  secondary: ["text", "surface", "transparent"],
  outline: ["text", "bg", "hairline"],
  destructive: ["danger", "tint-danger", "transparent"],
  error: ["danger", "tint-danger", "transparent"],
  success: ["success", "tint-success", "transparent"],
  warning: ["warning", "tint-warning", "transparent"],
  info: ["primary", "tint-accent", "transparent"],
} as const;

for (const mode of ["light", "dark"]) {
  const tokens = {
    ...declarations(":root"),
    ...(mode === "dark" && declarations(".dark")),
    ...declarations("theme"),
  };
  function resolve(token: string): Rgb {
    const value = tokens[token];
    const alias = value?.match(/^var\(--([\w-]+)\)$/);
    if (alias) return resolve(alias[1]);

    const composite = value?.match(/^color-mix\(in srgb, var\(--([\w-]+)\) (\d+)%, var\(--([\w-]+)\)\)$/);
    if (composite) return mix(resolve(composite[1]), resolve(composite[3]), Number(composite[2]) / 100);

    if (!value || !/^#[\da-f]{6}$/i.test(value)) {
      throw new Error(`Expected an sRGB colour for --${token}, got ${value}`);
    }
    const channel = (offset: number) => parseInt(value.slice(offset, offset + 2), 16) / 255;
    return [channel(1), channel(3), channel(5)];
  }

  function color(name: string, backdrop?: string): Rgb {
    const [base, opacity] = name.split("/");
    const rgb = resolve(base.startsWith("--") ? base.slice(2) : "color-" + base);
    if (opacity === undefined) return rgb;
    if (!backdrop) throw new Error(`Expected a backdrop for ${name}`);
    return mix(rgb, color(backdrop), Number(opacity) / 100);
  }

  function check(fg: string, bg: string, minimum = 4.5, backdrop?: string) {
    const a = luminance(color(fg, backdrop));
    const b = luminance(color(bg, backdrop));
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio, `${mode}: ${fg} on ${bg}${backdrop ? ` over ${backdrop}` : ""}`).toBeGreaterThanOrEqual(
      minimum
    );
  }

  function checkVariant(classes: string, [fg, bg, border]: readonly [string, string, string]) {
    const utilities = classes.split(" ");
    expect(utilities).toContain("text-" + fg);
    expect(utilities).toContain("bg-" + bg);
    expect(utilities).toContain("border-" + border);
    expect(utilities).toContain("focus-visible:ring-2");
    expect(utilities).toContain("focus-visible:ring-ring");

    const surrounds = ["background", "surface"];
    const states = utilities.flatMap((utility) => {
      if (utility === "disabled:bg-muted") {
        expect(utilities).toContain("disabled:not-data-loading:text-muted-foreground");
        expect(utilities).toContain("*:data-[slot=button-loading-indicator]:text-muted-foreground");
        check("muted-foreground", "muted");
        return [];
      }
      const fill = utility.match(/:bg-([\w/-]+)$/);
      return fill ? [fill[1]] : [];
    });

    for (const surface of surrounds) {
      // Hairlines are decorative. The focus ring and filled action boundaries
      // remain essential visual indicators against their surrounding surfaces.
      check("ring", surface, 3);
      for (const fill of new Set([bg, ...states])) {
        check(fg, fill === "transparent" ? surface : fill, 4.5, surface);
        if (bg === "text" || bg === "danger") check(fill, surface, 3, surface);
      }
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
