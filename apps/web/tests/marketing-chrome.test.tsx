import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { MarketingFooter } from "@/components/marketing/marketing-footer";

const useSession = mock<() => { data: { user: object } | null; isPending: boolean }>();
mock.module("@/lib/auth-client", () => ({ useSession }));

GlobalRegistrator.register({ url: "http://localhost:3000" });
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");
const { MarketingHeader } = await import("@/components/marketing/marketing-header");
const docsUrl = process.env.NEXT_PUBLIC_DOCS_URL || "/developers/api";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  useSession.mockReset();
  useSession.mockReturnValue({ data: null, isPending: false });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

afterAll(async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
  await GlobalRegistrator.unregister();
});

function get<T extends HTMLElement = HTMLElement>(selector: string) {
  const element = host.querySelector<T>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
}

function expectLinks(scope: HTMLElement, links: [label: string, href: string][]) {
  for (const [label, href] of links) {
    const link = [...scope.querySelectorAll("a")].find(
      (anchor) => anchor.textContent === label && anchor.getAttribute("href") === href
    );
    expect(link, label).toBeDefined();
    expect(link?.tabIndex, label).toBe(0);
    expect(link?.classList.contains("focus-visible:ring-ring"), label).toBe(true);
  }
}

function expectNoNestedActions() {
  expect(host.querySelectorAll("a button, button a")).toHaveLength(0);
}

const navLinks: [string, string][] = [
  ["How it works", "/#how-it-works"],
  ["Explore", "/explore"],
  ["Pricing", "/pricing"],
  ["Developers", "/developers/api"],
  ["Status", "/status"],
];

test("guest CTAs are focusable links and the mobile disclosure retains its labels and destinations", async () => {
  await act(async () => root.render(<MarketingHeader />));
  expectNoNestedActions();

  const header = get('[data-testid="marketing-header"]');
  const desktopNav = get('nav[aria-label="Main navigation"]');
  expect(desktopNav.classList.contains("lg:flex")).toBe(true);
  expectLinks(desktopNav, navLinks);

  const toggle = get<HTMLButtonElement>('button[aria-label="Open menu"]');
  const panel = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
  expect(panel).toBeInstanceOf(HTMLElement);
  expect(toggle.parentElement?.classList.contains("lg:hidden")).toBe(true);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(panel?.hidden).toBe(true);
  expect(toggle.classList.contains("focus-visible:ring-ring")).toBe(true);
  expect(header.querySelectorAll('button[aria-label="Switch to dark mode"]')).toHaveLength(2);
  expectLinks(header, [
    ["DevOrbyx", "/"],
    ["Sign in", "/sign-in"],
    ["Start building", "/sign-in"],
  ]);

  toggle.focus();
  expect(document.activeElement).toBe(toggle);
  await act(async () => toggle.click());
  expect(toggle.getAttribute("aria-label")).toBe("Close menu");
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(panel?.hidden).toBe(false);
  expectNoNestedActions();
  expectLinks(get('nav[aria-label="Mobile navigation"]'), navLinks);
  expectLinks(get(`[id="${panel?.id}"]`), [
    ["Sign in", "/sign-in"],
    ["Start building", "/sign-in"],
  ]);

  const cta = get<HTMLAnchorElement>(`[id="${panel?.id}"] a[href="/sign-in"]`);
  cta.focus();
  expect(document.activeElement).toBe(cta);
  cta.addEventListener("click", (event) => event.preventDefault(), { once: true });
  await act(async () => cta.click());
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(panel?.hidden).toBe(true);
});

test("pending sessions guard the loading pulse and authenticated CTAs link to the dashboard", async () => {
  useSession.mockReturnValue({ data: null, isPending: true });
  await act(async () => root.render(<MarketingHeader />));
  const pulse = get(".animate-pulse");
  expect(pulse.classList.contains("motion-reduce:animate-none")).toBe(true);
  expect(pulse.getAttribute("aria-hidden")).toBe("true");
  expect(host.querySelectorAll('a[href="/sign-in"]')).toHaveLength(0);

  useSession.mockReturnValue({ data: { user: {} }, isPending: false });
  await act(async () => root.render(<MarketingHeader />));
  expectLinks(get("header"), [["Dashboard", "/dashboard"]]);
  await act(async () => get('button[aria-label="Open menu"]').click());
  const panelId = get('button[aria-label="Close menu"]').getAttribute("aria-controls");
  expectLinks(get(`[id="${panelId}"]`), [["Dashboard", "/dashboard"]]);
  expect(host.querySelector('a[href="/sign-in"]')).toBeNull();
  expectNoNestedActions();
});

test("footer preserves status, documentation and product links without decorative motion", async () => {
  await act(async () => root.render(<MarketingFooter />));
  const footer = get('[data-testid="marketing-footer"]');
  expectNoNestedActions();
  expectLinks(footer, [
    ["DevOrbyx", "/"],
    ["Status", "/status"],
    ["Pricing", "/pricing"],
    ["How it works", "/#how-it-works"],
    ["Explore", "/explore"],
    ["Documentation", docsUrl],
    ["REST API Reference", "/developers/api"],
    ["Terms of Service", "/legal/terms"],
    ["Privacy Policy", "/legal/privacy"],
  ]);
  const docs = [...footer.querySelectorAll("a")].find(
    (link) => link.textContent === "Documentation"
  );
  expect(docs?.target).toBe("_blank");
  expect(docs?.rel).toBe("noopener noreferrer");
  expect(footer.querySelector(".animate-ping")).toBeNull();
  expect(footer.querySelector('a[href="/#architecture"], a[href^="https://github.com"], a[href^="https://twitter.com"]')).toBeNull();
});
