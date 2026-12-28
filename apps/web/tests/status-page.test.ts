import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { renderToString } from "react-dom/server";
import StatusPage, { metadata } from "../src/app/status/page";
import { badgeVariants } from "@/components/ui/badge";
import { getServices, STATUS_LABELS } from "@/lib/service-status";
import { resetMaintenanceModeCache } from "@/lib/maintenance";
import { db } from "@/db";

type MockDbClient = {
  select: (fields?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbClient;

function buildDbChain(rows: unknown[]): Promise<unknown[]> & Record<string, unknown> {
  const promise = Promise.resolve(rows);
  const chain: Record<string, unknown> = {};
  chain.from = () => promise;
  chain.where = () => promise;
  chain.limit = () => promise;
  return Object.assign(promise, chain) as never;
}

describe("Task 90: System status page", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];
  const savedMaintenance = process.env.MAINTENANCE_MODE;
  const savedStatusPageUrl = process.env.NEXT_PUBLIC_STATUS_PAGE_URL;

  beforeEach(() => {
    delete process.env.MAINTENANCE_MODE;
    delete process.env.NEXT_PUBLIC_STATUS_PAGE_URL;
    resetMaintenanceModeCache();
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    if (savedMaintenance === undefined) delete process.env.MAINTENANCE_MODE;
    else process.env.MAINTENANCE_MODE = savedMaintenance;
    if (savedStatusPageUrl === undefined) delete process.env.NEXT_PUBLIC_STATUS_PAGE_URL;
    else process.env.NEXT_PUBLIC_STATUS_PAGE_URL = savedStatusPageUrl;
    resetMaintenanceModeCache();
  });

  async function renderWithDbFlag(value: boolean): Promise<string> {
    const spy = spyOn(dbMock, "select").mockReturnValue(
      buildDbChain(value ? [{ key: "maintenance_mode", value: true }] : []) as never
    );
    activeSpies.push(spy);
    const jsx = await StatusPage();
    return renderToString(jsx);
  }

  it("lists all core services with human-readable statuses", () => {
    const services = getServices(false);
    expect(services.map((s) => s.name)).toEqual(["AI Chat", "GitHub Integration", "Billing"]);
    expect(services.every((s) => STATUS_LABELS[s.status])).toBe(true);
  });

  it("renders operational indicators and success banner when maintenance is off", async () => {
    const html = await renderWithDbFlag(false);
    expect(html).toContain("All systems operational");
    expect(html).toContain("Manual baseline");
    expect(html).not.toContain("healthy and responding normally");
    expect(html).toContain("AI Chat");
    expect(html).toContain("GitHub Integration");
    expect(html).toContain("Billing");
    expect(html).toContain(STATUS_LABELS.operational);
    expect(html).not.toContain(STATUS_LABELS.maintenance);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toMatch(/<h1\b[^>]*>System Status<\/h1>/);
    expect(html).not.toMatch(/<main\b/); // RootLayout owns the main landmark.
    expect(html).toContain('aria-labelledby="status-services"');
    expect(metadata.title).toBe("System Status — DevOrbyx");
    expect(html).toContain("Subscribe for updates: available via our status provider soon.");
  });

  it("renders the maintenance banner when the flag is on", async () => {
    const html = await renderWithDbFlag(true);
    expect(html).toContain("Scheduled maintenance in progress");
    expect(html).toContain("Manual baseline");
    expect(html).toContain(STATUS_LABELS.maintenance);

    const serviceList = html.match(/<ul\b[^>]*>[\s\S]*?<\/ul>/)?.[0] ?? "";
    const rows = serviceList.match(/<li\b[^>]*>[\s\S]*?<\/li>/g) ?? [];
    expect(rows).toHaveLength(3);
    for (const [index, service] of getServices(true).entries()) {
      expect(rows[index]).toContain(service.name);
      expect(rows[index]).toContain(service.description);
      expect(rows[index]).toContain('aria-hidden="true"');
      expect(rows[index]).toContain(`>${STATUS_LABELS[service.status]}</span>`);
    }
    expect(html).not.toMatch(/animate-(?!none)/);
  });

  it("preserves the configured subscription link and its motion and focus affordances", async () => {
    process.env.NEXT_PUBLIC_STATUS_PAGE_URL = " https://status.example.com/ ";
    const html = await renderWithDbFlag(false);
    const link = html.match(/<a\b[^>]*>Subscribe for updates<\/a>/)?.[0] ?? "";
    expect(link).toContain('href="https://status.example.com/"');
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(link).toContain("bg-primary text-primary-foreground");
    expect(link).toContain("focus-visible:ring-ring");
    expect(link).toContain("motion-reduce:transition-none");
    expect(html).not.toContain("available via our status provider soon");
  });
});

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => {
    const srgb = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  const [red, green, blue] = channels;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

describe("Status page colour tokens", () => {
  it.each([
    ["success", "border-success bg-surface text-success"],
    ["warning", "border-warning bg-surface text-warning"],
    ["info", "border-input bg-surface text-info-foreground"],
    ["error", "border-danger bg-surface text-danger"],
  ] as const)("uses semantic tokens for the %s badge", (variant, classes) => {
    expect(badgeVariants({ variant })).toContain(classes);
  });

  it.each([":root", ".dark"])("meets contrast thresholds in %s", async (theme) => {
    const css = await Bun.file(new URL("../src/app/globals.css", import.meta.url)).text();
    const declarations = css.split(`\n${theme} {`)[1]?.split("}")[0] ?? "";
    const tokens = new Map(
      Array.from(declarations.matchAll(/--([\w-]+): (#[a-f\d]{6});/gi), ([, name, value]) => [
        name,
        value,
      ])
    );

    const pairs = [
      ["text", "bg", 4.5],
      ["text-muted", "bg", 4.5],
      ["text", "surface", 4.5],
      ["text-muted", "surface", 4.5],
      ["success", "surface", 4.5],
      ["warning", "surface", 4.5],
      ["danger", "surface", 4.5],
      ["on-accent", "accent", 4.5],
      ["accent", "bg", 3],
      ["border-control", "bg", 3],
      ["border-control", "surface", 3],
    ] as const;

    for (const [foreground, background, minimum] of pairs) {
      const first = relativeLuminance(tokens.get(foreground) ?? "");
      const second = relativeLuminance(tokens.get(background) ?? "");
      const ratio = (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
      expect(ratio, `${foreground} on ${background} in ${theme}`).toBeGreaterThanOrEqual(minimum);
    }
  });
});
