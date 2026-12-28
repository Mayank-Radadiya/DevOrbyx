import { readdirSync, readFileSync } from "node:fs";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { PricingComparison } from "@/app/pricing/pricing-comparison";
import { PricingFaq } from "@/app/pricing/pricing-faq";
import { PricingView } from "@/app/pricing/pricing-view";

GlobalRegistrator.register();
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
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
  const node = host.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

function expectPlanLinks() {
  for (const [href, label] of [
    ["/sign-in?plan=free", "Get Started Free"],
    ["/sign-in?plan=pro", "Start Pro Trial"],
    [
      "mailto:sales@devorbit.io?subject=DevOrbyx%20Enterprise%20Inquiry",
      "Contact Enterprise Sales",
    ],
  ]) {
    const link = get<HTMLAnchorElement>(`a[href="${href}"]`);
    expect(link.textContent).toBe(label);
    expect(link.querySelector("button")).toBeNull();
    expect(link.tabIndex).toBe(0);
    expect(link.classList.contains("focus-visible:ring-ring")).toBe(true);
  }
}

test("renders all plans and preserves the exact plan links across both billing intervals", async () => {
  await act(async () => root.render(<PricingView />));

  expect(host.querySelectorAll("h1")).toHaveLength(1);
  expect(get("h1").textContent).toBe("Simple Plans for Teams of Every Size");
  const plans = get('section[aria-label="Pricing plans"]');
  expect(Array.from(plans.querySelectorAll("h2"), (heading) => heading.textContent)).toEqual([
    "Free",
    "Pro",
    "Enterprise",
  ]);
  expect(plans.textContent).toContain("$0");
  expect(plans.textContent).toContain("500 PR reviews / month");
  expect(plans.textContent).toContain("Custom");

  const group = get('[role="group"][aria-label="Billing interval"]');
  const [monthly, annual] = group.querySelectorAll("button");
  const proPrice = get('[aria-live="polite"][aria-atomic="true"]');
  expect(annual.textContent).toContain("Save 20%");
  expect(monthly.getAttribute("aria-pressed")).toBe("true");
  expect(annual.getAttribute("aria-pressed")).toBe("false");
  expect(proPrice.firstElementChild?.textContent).toBe("$20");
  expectPlanLinks();

  for (const [selected, other, price, intervalLabel] of [
    [annual, monthly, "$16", "/ month (billed annually)"],
    [monthly, annual, "$20", "/ month"],
  ] as const) {
    expect(selected.type).toBe("button");
    expect(selected.tabIndex).toBe(0);
    expect(selected.classList.contains("focus-visible:ring-ring")).toBe(true);
    expect(selected.classList.contains("motion-reduce:transition-none")).toBe(true);
    selected.focus();
    await act(async () => selected.click());
    expect(document.activeElement).toBe(selected);
    expect(selected.getAttribute("aria-pressed")).toBe("true");
    expect(other.getAttribute("aria-pressed")).toBe("false");
    expect(proPrice.firstElementChild?.textContent).toBe(price);
    expect(proPrice.lastElementChild?.textContent).toBe(intervalLabel);
    expectPlanLinks();
  }
});

test("provides a focusable scroll region and a captioned comparison with row and column headers", async () => {
  await act(async () =>
    root.render(
      <>
        <PricingComparison />
        <PricingFaq />
      </>
    )
  );

  const region = get('[role="region"][tabindex="0"]');
  const headingId = region.getAttribute("aria-labelledby");
  expect(document.getElementById(headingId ?? "")?.textContent).toBe(
    "Compare Plan Features & Quotas"
  );
  region.focus();
  expect(document.activeElement).toBe(region);
  expect(region.classList.contains("overflow-x-auto")).toBe(true);
  expect(region.classList.contains("focus-visible:ring-ring")).toBe(true);

  const table = get<HTMLTableElement>("[role=region] table");
  expect(table.caption?.textContent).toBe("DevOrbyx plan features and quotas");
  expect(table.classList.contains("tabular-nums")).toBe(true);
  expect(
    Array.from(table.querySelectorAll('thead th[scope="col"]'), (cell) => cell.textContent)
  ).toEqual(["Feature", "Free", "Pro", "Enterprise"]);
  const rows = table.querySelectorAll("tbody tr");
  expect(rows).toHaveLength(7);
  for (const row of rows) {
    expect(row.querySelectorAll('th[scope="row"]')).toHaveLength(1);
    expect(row.querySelectorAll("td")).toHaveLength(3);
  }
  expect(Array.from(rows[2].querySelectorAll("td"), (cell) => cell.textContent)).toEqual([
    "50",
    "2,000",
    "Unlimited",
  ]);
  expect(rows[4].querySelector("td .sr-only")?.textContent).toBe("Not included");
  expect(get("#pricing-faq-title").textContent).toBe("Frequently Asked Questions");
});

test("uses semantic colors throughout the pricing route", () => {
  const route = new URL("../src/app/pricing/", import.meta.url);
  for (const file of readdirSync(route).filter((name) => name.endsWith(".tsx"))) {
    const source = readFileSync(new URL(file, route), "utf8");
    expect(source, file).not.toMatch(/#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})\b/i);
    expect(source, file).not.toMatch(/\b(?:rgba?|hsla?|oklch|oklab)\(/i);
    expect(source, file).not.toMatch(
      /\b(?:bg|border|text|ring|outline|divide|fill|stroke)-(?:[a-z]+-\d{2,3}|black|white)\b/
    );
    expect(source, file).not.toMatch(/\b(?:bg|border|ring|outline|divide|fill|stroke)-\[/);
  }
});
