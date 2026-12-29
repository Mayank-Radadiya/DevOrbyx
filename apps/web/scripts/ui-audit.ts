/**
 * With the local dev server running and other builders idle, check memory_pressure -Q,
 * then run bun apps/web/scripts/ui-audit.ts --out run_artifacts/ui-audit.
 * All cases run sequentially in one headless Chromium instance.
 */
import { chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { inspectPreviewDocument } from "../src/lib/ui-preview/audit-dom";
import {
  findPreviewBinding, previewScreens, resolvePreview,
  type PreviewSelection,
} from "../src/lib/ui-preview/manifest";
import { previewReads } from "../src/lib/ui-preview/preview-runtime";
import { previewClock, previewHref, previewPath } from "../src/lib/ui-preview/preview-url";
import { readRouteManifest } from "../src/lib/ui-preview/route-manifest";

const usage = `Usage: bun apps/web/scripts/ui-audit.ts [--screens a,b] [--wave 0|1|2] [--out dir] [--full]
Run against a local dev server (UI_AUDIT_URL defaults to http://localhost:3000).
On macOS, check memory_pressure -Q and run when other builders are idle.
Pass --full to save full-page images alongside viewport images.`;
const widths = [375, 768, 1280, 1440];
const height = 900;
const themes = ["light", "dark"] as const;
type Theme = (typeof themes)[number];
const hydration = /hydrat|server.rendered html|did not match.*server|minified react error #(?:418|423|425)/i;

interface AuditCase {
  fixture: PreviewSelection;
  width: number;
  theme: Theme;
}
interface LinkIssue { href: string; reason: string }
interface Capture {
  screen: string;
  state: string;
  role: string;
  width: number;
  theme: Theme;
  files: string[];
  failure?: string;
  overflow?: Omit<ReturnType<typeof inspectPreviewDocument>, "hrefs" | "anchors">;
  consoleErrors: string[];
  pageErrors: string[];
  hydrationWarnings: string[];
  brokenLinks: LinkIssue[];
  unverifiedLinks: LinkIssue[];
}

const webDirectory = resolve(import.meta.dir, "..");

function parseOptions() {
  const { values } = parseArgs({ options: {
    screens: { type: "string" }, wave: { type: "string" }, out: { type: "string" },
    full: { type: "boolean" }, help: { type: "boolean", short: "h" },
  } });
  if (values.help) return null;
  if (values.wave !== undefined && !["0", "1", "2"].includes(values.wave)) {
    throw new Error("--wave expects 0, 1 or 2.");
  }
  const screenIds = values.screens?.split(",");
  const unknown = screenIds?.filter((id) => !previewScreens.some((screen) => screen.id === id));
  if (unknown?.length) throw new Error(`Unknown --screens values: ${unknown.join(", ")}`);
  const selected = previewScreens.filter(({ id, wave }) =>
    (!screenIds || screenIds.includes(id)) && (values.wave === undefined || Number(values.wave) === wave));
  if (!selected.length) throw new Error("No preview fixtures match those filters.");

  const url = new URL(process.env.UI_AUDIT_URL ?? "http://localhost:3000");
  if (!["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("UI_AUDIT_URL must point to a loopback dev server.");
  }

  return {
    selected, origin: url.origin, full: values.full ?? false,
    out: resolve(values.out ?? "run_artifacts/ui-audit"),
    routes: readRouteManifest(join(webDirectory, "src/app"), join(webDirectory, "public")),
  };
}

type Options = NonNullable<ReturnType<typeof parseOptions>>;

async function openPreview(page: Page, href: string, theme: Theme) {
  const response = await page.goto(href, { waitUntil: "domcontentloaded", timeout: 65_000 });
  if (!response?.ok()) {
    const detail = response?.status() === 409 ? ` (${await response.text()})` : "";
    throw new Error(`Preview returned HTTP ${response?.status() ?? "unknown"} for ${href}${detail}`);
  }
  await page.locator('[data-preview-ready="true"]').waitFor({ state: "attached" });
  await page.waitForFunction(async (expectedTheme) => {
    await document.fonts.ready;
    return document.documentElement.classList.contains(expectedTheme);
  }, theme);
}

async function checkLinks(
  page: Page, href: string, capture: Capture, documentState: ReturnType<typeof inspectPreviewDocument>, options: Options,
) {
  const checked = new Map([[href, new Set(documentState.anchors)]]);
  for (const targetHref of documentState.hrefs) {
    const url = URL.parse(targetHref);
    if (!url) {
      capture.brokenLinks.push({ href: targetHref, reason: "Malformed URL" });
      continue;
    }
    if (url.origin !== options.origin) continue;

    const { pathname, search, hash, searchParams } = url;
    const isPreview = pathname === previewPath || pathname === `${previewPath}/`;
    if (isPreview && resolvePreview(searchParams) === null) {
      capture.brokenLinks.push({ href: targetHref, reason: "Unknown preview fixture" });
      continue;
    }

    const route = options.routes.match(pathname);
    if (!isPreview && !route) {
      capture.brokenLinks.push({ href: targetHref, reason: "No app route or public file" });
      continue;
    }
    if (route?.service) {
      capture.unverifiedLinks.push({ href: targetHref, reason: "Route matched. Live data, session or service behavior was not checked." });
    }
    if (!hash) continue;

    const binding = isPreview ? null : findPreviewBinding(pathname + search, capture.role);
    const preview = isPreview ? pathname + search : binding
      ? previewHref(binding.screen.id, binding.variant.state, binding.variant.role) : null;
    if (!preview) {
      capture.unverifiedLinks.push({ href: targetHref, reason: "No registered preview for this fragment destination" });
      continue;
    }

    let id: string;
    try {
      id = decodeURIComponent(hash.slice(1));
    } catch {
      capture.brokenLinks.push({ href: targetHref, reason: "Invalid fragment encoding" });
      continue;
    }
    if (id === "top") continue;
    const destination = new URL(preview, options.origin).href;
    let anchors = checked.get(destination);
    if (!anchors) {
      try {
        await openPreview(page, destination, capture.theme);
        anchors = new Set(await page.locator("[id], a[name]").evaluateAll((elements) =>
          elements.map((element) => element.id || element.getAttribute("name"))));
        checked.set(destination, anchors);
      } catch (error) {
        capture.brokenLinks.push({ href: targetHref, reason: String(error) });
        continue;
      }
    }
    if (!anchors.has(id)) capture.brokenLinks.push({ href: targetHref, reason: "Fragment target is missing" });
  }
}

async function captureFixture(browser: Browser, audit: AuditCase, options: Options) {
  const { fixture: { screen, variant: { state, role } }, width, theme } = audit;
  const capture: Capture = {
    screen: screen.id, state, role, width, theme, files: [],
    consoleErrors: [], pageErrors: [], hydrationWarnings: [], brokenLinks: [], unverifiedLinks: [],
  };
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: theme, reducedMotion: "reduce", serviceWorkers: "block", timezoneId: "UTC",
    storageState: { cookies: [], origins: [{ origin: options.origin, localStorage: [
      { name: "theme", value: theme }, { name: "devorbit_cookie_consent", value: "rejected" },
    ] }] },
  });
  try {
    let reads = previewReads(audit.fixture);
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const key = url.pathname + url.search;
      const sameOrigin = url.origin === options.origin;
      if (!request.isNavigationRequest() && request.method() === "GET" &&
          (sameOrigin || key === "/api/auth/get-session") && Object.hasOwn(reads, key)) {
        const { body, status = 200 } = reads[key];
        return route.fulfill({
          status, ...(status === 204 ? {} : { json: body }),
          headers: { "access-control-allow-origin": options.origin, "access-control-allow-credentials": "true" },
        });
      }
      if (!sameOrigin || request.method() !== "GET") return route.abort();
      if (request.isNavigationRequest() && url.pathname.replace(/\/$/, "") === previewPath) {
        const selection = resolvePreview(url.searchParams);
        if (selection === null) return route.abort();
        reads = previewReads(selection === "index" ? null : selection);
        // Do not let proxy or route redirects reach an app loader.
        const response = await route.fetch({ maxRedirects: 0, timeout: 60_000 });
        if (response.status() >= 300 && response.status() < 400) {
          return route.fulfill({ status: 409, body: `Unexpected preview redirect to ${response.headers().location}` });
        }
        return route.fulfill({ response });
      }
      if (!request.isNavigationRequest() && (url.pathname.startsWith("/_next/static/") ||
          url.pathname.startsWith("/__nextjs_font/") ||
          options.routes.assets.has(url.pathname) || url.pathname === "/favicon.ico" ||
          (url.pathname === "/_next/image" && options.routes.assets.has(url.searchParams.get("url") ?? "")))) {
        return route.continue();
      }
      return route.abort();
    });

    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on("console", (message) => {
      const type = message.type();
      if (type === "error") capture.consoleErrors.push(message.text());
      if ((type === "warning" || type === "error") && hydration.test(message.text())) {
        capture.hydrationWarnings.push(message.text());
      }
    });
    page.on("pageerror", (error) => capture.pageErrors.push(error.stack ?? error.message));
    await page.clock.setFixedTime(new Date(previewClock));
    const href = new URL(previewHref(screen.id, state, role), options.origin).href;
    await openPreview(page, href, theme);
    const { hrefs, anchors, ...overflow } = await page.evaluate(inspectPreviewDocument);
    if (overflow.scrollWidth > overflow.viewportWidth) capture.overflow = overflow;

    const stem = `${screen.id}--${state}--${role}--${width}--${theme}`;
    for (const fullPage of options.full ? [false, true] : [false]) {
      const file = `${stem}${fullPage ? "--full" : ""}.png`;
      await page.screenshot({ path: join(options.out, file), fullPage, animations: "disabled" });
      capture.files.push(file);
    }

    await checkLinks(page, href, capture, { ...overflow, hrefs, anchors }, options);
  } catch (error) {
    capture.failure = String(error);
  } finally {
    await context.close();
  }
  return capture;
}

function failed(capture: Capture, expectedFiles: number) {
  return Boolean(capture.failure || capture.overflow || capture.files.length !== expectedFiles ||
    capture.consoleErrors.length || capture.pageErrors.length || capture.hydrationWarnings.length ||
    capture.brokenLinks.length);
}

async function run() {
  const options = parseOptions();
  if (!options) {
    console.log(usage);
    return;
  }
  await mkdir(options.out, { recursive: true });
  const captures: Capture[] = [];
  const expectedFiles = options.full ? 2 : 1;
  let fatalError: string | undefined;
  try {
    const browser = await chromium.launch({ headless: true });
    try {
      for (const screen of options.selected) {
        for (const variant of screen.variants) {
          for (const width of widths) {
            for (const theme of themes) {
              captures.push(await captureFixture(browser, { fixture: { screen, variant }, width, theme }, options));
            }
          }
        }
      }
    } finally {
      await browser.close();
    }
  } catch (error) {
    fatalError = String(error);
  }

  const expectedCases = options.selected.reduce((total, screen) => total + screen.variants.length, 0) * widths.length * themes.length;
  const failureCount = captures.filter((capture) => failed(capture, expectedFiles)).length;
  const reportPath = join(options.out, "report.json");
  await writeFile(reportPath, JSON.stringify({
    origin: options.origin, widths, height, themes, clock: previewClock, expectedCases, expectedFiles,
    failureCount, fatalError, captures,
  }, null, 2) + "\n");
  console.table(captures.map((capture) => ({
    screen: capture.screen, state: capture.state, role: capture.role, width: capture.width, theme: capture.theme,
    PNGs: capture.files.length, overflow: capture.overflow ? capture.overflow.scrollWidth - capture.overflow.viewportWidth : 0,
    console: capture.consoleErrors.length, page: capture.pageErrors.length, hydration: capture.hydrationWarnings.length,
    broken: capture.brokenLinks.length, unverified: capture.unverifiedLinks.length, result: failed(capture, expectedFiles) ? "FAIL" : "PASS",
  })));
  console.log(`${captures.length}/${expectedCases} cases recorded, ${failureCount} failed. ${reportPath}`);
  if (fatalError) console.error(fatalError);
  if (fatalError || failureCount || captures.length !== expectedCases) process.exitCode = 1;
}

void run().catch((error: unknown) => {
  console.error(error);
  console.error(usage);
  process.exitCode = 1;
});
