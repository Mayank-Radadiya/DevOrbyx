import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { spyOn } from "bun:test";
import { act, createElement, type ReactElement } from "react";
import * as dialog from "../../src/components/ui/dialog";

/** Mounts the real invite components so tests can submit and inspect the form. */
export async function mountInviteUi(element: ReactElement) {
  const { fetch, Response } = globalThis;
  GlobalRegistrator.register({ url: "http://localhost" });
  Object.assign(globalThis, { fetch, Response });
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousActEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement("div"));
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(host);
  // Keep the form mounted in the DOM emulator. The CI browser smoke test opens the real portal.
  const content = spyOn(dialog, "DialogContent").mockImplementation(({ children }) =>
    createElement("div", null, children)
  );
  const cleanup = async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      content.mockRestore();
      environment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
      await GlobalRegistrator.unregister();
    }
  };
  try {
    await act(async () => root.render(element));
    return { host, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

/** Clicks the rendered control and flushes its React updates. */
export async function clickInviteControl(selector: string) {
  const button = document.querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error(`Missing invite control ${selector}`);
  await act(async () => button.click());
}

/** Enters an invite address and submits through the rendered form. */
export async function submitInvite(email: string) {
  const input = document.querySelector<HTMLInputElement>(
    'form input[name="email"], form input[name="github_username"]'
  );
  if (!input?.form) throw new Error("Missing invitation form");
  const form = input.form;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, email);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    form.requestSubmit();
  });
}

/** Stubs the HTTP boundary while preserving Bun's fetch type. */
export function spyOnInviteFetch(
  respond: (...args: Parameters<typeof fetch>) => Promise<Response>
) {
  return spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(respond, { preconnect: () => undefined })
  );
}
