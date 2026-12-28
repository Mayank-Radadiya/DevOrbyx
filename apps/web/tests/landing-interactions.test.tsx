import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { WAITLIST_SUCCESS_MESSAGE } from "../src/lib/validations/waitlist";

const { fetch, Response } = globalThis;
GlobalRegistrator.register();
Object.assign(globalThis, { fetch, Response });
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");
const { WaitlistForm } = await import("../src/components/landing/waitlist-form");
const { PolicyTerminal } = await import("../src/components/landing/policy-terminal");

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

async function submit(email: string) {
  const input = host.querySelector<HTMLInputElement>('input[name="email"]');
  if (!input?.form) throw new Error("Missing waitlist email field");
  const form = input.form;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, email);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    form.requestSubmit();
  });
}

test("compact and full forms keep their submission sources and announce success", async () => {
  const request = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(async () => new Response(null, { status: 201 }), { preconnect: () => undefined })
  );
  try {
    for (const source of ["hero_banner", "final_cta"] as const) {
      await act(async () => {
        root.render(
          <WaitlistForm key={source} source={source} compact={source === "hero_banner"} />
        );
      });
      expect(host.querySelector("button")?.textContent).toBe("Join waitlist");
      await submit("reviewer@example.com");
      expect(request).toHaveBeenLastCalledWith(
        "/api/waitlist",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ email: "reviewer@example.com", source, website: "" }),
        })
      );
      expect(
        host.querySelector('[role="status"] [data-testid="waitlist-success"]')?.textContent
      ).toBe(WAITLIST_SUCCESS_MESSAGE);
    }
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    request.mockRestore();
  }
});

test("associates field errors with the email and announces server rejections", async () => {
  const request = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(async () => new Response(null, { status: 429 }), { preconnect: () => undefined })
  );
  try {
    await act(async () => root.render(<WaitlistForm compact />));
    await submit("invalid-email");
    expect(request).not.toHaveBeenCalled();
    const input = host.querySelector<HTMLInputElement>('input[name="email"]');
    expect(input?.getAttribute("aria-invalid")).toBe("true");
    expect(input?.getAttribute("aria-describedby")).toBe(host.querySelector('[role="alert"]')?.id);
    await submit("reviewer@example.com");
    expect(input?.getAttribute("aria-invalid")).toBe("false");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Too many attempts. Please try again later."
    );
  } finally {
    request.mockRestore();
  }
});

test("the policy feed filters events and still simulates a new event on demand", async () => {
  await act(async () => root.render(<PolicyTerminal />));
  const buttons = [...host.querySelectorAll<HTMLButtonElement>("button")];
  const blocked = buttons.find((button) => button.textContent === "Blocked");
  const simulate = buttons.find((button) => button.textContent === "Simulate");
  expect(blocked?.getAttribute("aria-pressed")).toBe("false");
  expect(host.querySelector('table[aria-label="Policy events"]')?.textContent).toContain(
    "zone blocked"
  );

  await act(async () => blocked?.click());
  expect(blocked?.getAttribute("aria-pressed")).toBe("true");
  expect(host.querySelector('button[aria-pressed="true"]')?.textContent).toBe("Blocked");
  expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(host.querySelector("tbody")?.textContent).toContain("zone blocked");

  await act(async () => simulate?.click());
  expect(host.querySelector('[aria-live="polite"]')?.textContent).toContain("5 events intercepted");
});
