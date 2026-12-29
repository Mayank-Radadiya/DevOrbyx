import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";

const { fetch, Response } = globalThis;
GlobalRegistrator.register();
Object.assign(globalThis, { fetch, Response });
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = await import("react-dom/client");
const navigation = await import("next/navigation");
const auth = await import("@/lib/auth-client");
const { CommandMenu, CommandMenuTrigger } = await import("@/components/layout/command-menu");

let host: HTMLDivElement;
let root: Root;
let routes: string[];
const spies: Array<{ mockRestore: () => void }> = [];

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  routes = [];
  spies.push(
    spyOn(navigation, "usePathname").mockReturnValue("/dashboard/acme"),
    spyOn(navigation, "useRouter").mockReturnValue({
      push: (route) => {
        routes.push(route);
      },
      back: () => {},
      forward: () => {},
      refresh: () => {},
      replace: () => {},
      prefetch: () => {},
      bfcacheId: "workspace",
    }),
    spyOn(auth, "useSession").mockReturnValue({
      data: { user: { id: "user-1" }, session: { id: "session-1" } },
      isPending: false,
    } as ReturnType<typeof auth.useSession>)
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  for (const spy of spies.splice(0)) spy.mockRestore();
});

afterAll(async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
  await GlobalRegistrator.unregister();
});

function get<T extends HTMLElement = HTMLElement>(testId: string): T {
  const element = document.querySelector<T>(`[data-testid="${testId}"]`);
  if (!element) throw new Error(`Missing ${testId}`);
  return element;
}

async function press(key: string, options?: KeyboardEventInit) {
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options })
    );
  });
}

async function mountMenu() {
  await act(async () =>
    root.render(
      <>
        <CommandMenuTrigger />
        <CommandMenu />
      </>
    )
  );
  const trigger = get<HTMLButtonElement>("command-menu-trigger");
  trigger.focus();
  return trigger;
}

test("defers workspace fetch, announces loading and failure, and retries to an empty workspace", async () => {
  const pending = Promise.withResolvers<Response>();
  const request = spyOn(globalThis, "fetch")
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(Response.json([]));
  spies.push(request);

  const trigger = await mountMenu();
  expect(request).not.toHaveBeenCalled();

  await press("k", { ctrlKey: true });
  expect(request).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[data-slot="command-loading"]')?.textContent).toContain(
    "Loading navigation items..."
  );
  expect(document.querySelector('[data-slot="command-empty"]')).toBeNull();

  await act(async () => pending.resolve(new Response(null, { status: 503 })));
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "Couldn’t load workspaces."
  );
  await act(async () => get("command-menu-retry").click());
  expect(request).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(document.body.textContent).toContain("No workspaces or repositories yet.");

  const input = get<HTMLInputElement>("command-menu-input");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      input,
      "unmatched query"
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(document.querySelector('[data-slot="command-empty"]')?.textContent).toBe(
    "No results found."
  );

  await press("Escape");
  expect(document.activeElement?.getAttribute("data-testid")).toBe(trigger.dataset.testid);
  await act(async () => trigger.click());
  expect(request).toHaveBeenCalledTimes(2);
});

test("opens via the trigger and supports arrow selection, Enter and focus return", async () => {
  const request = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json([{ id: "org-1", name: "Acme", slug: "acme" }]))
    .mockResolvedValueOnce(Response.json([{ id: "repo-1", fullName: "acme/web" }]));
  spies.push(request);

  const trigger = await mountMenu();
  await act(async () => trigger.click());
  const input = get<HTMLInputElement>("command-menu-input");
  expect(document.activeElement?.getAttribute("data-testid")).toBe(input.dataset.testid);
  const selected = () =>
    document.getElementById(input.getAttribute("aria-activedescendant") ?? "")?.dataset.testid;
  await press("Home");
  expect(selected()).toBe("command-item-repo-repo-1");
  await press("ArrowDown");
  expect(selected()).toBe("command-item-org-acme");
  await press("ArrowUp");
  expect(selected()).toBe("command-item-repo-repo-1");
  await press("Enter");
  expect(routes).toEqual(["/dashboard/acme/repos/repo-1/chat"]);
  expect(document.activeElement?.getAttribute("data-testid")).toBe(trigger.dataset.testid);
});

test("keeps successful repository results available when another workspace fails to load", async () => {
  const request = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      Response.json([
        { id: "org-1", name: "Acme", slug: "acme" },
        { id: "org-2", name: "Other workspace", slug: "other" },
      ])
    )
    .mockResolvedValueOnce(Response.json([{ id: "repo-1", fullName: "acme/web" }]))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  spies.push(request);

  const trigger = await mountMenu();
  await act(async () => trigger.click());

  expect(request).toHaveBeenCalledTimes(3);
  expect(get("command-item-repo-repo-1").textContent).toContain("acme/web");
  expect(get("command-item-org-other").textContent).toContain("Other workspace");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "Couldn’t load some repositories."
  );
  expect(document.body.textContent).not.toContain("No workspaces or repositories yet.");
});

test("shows an inline error for a forbidden workspace response, without requesting repositories", async () => {
  const request = spyOn(globalThis, "fetch").mockResolvedValueOnce(
    new Response(null, { status: 403 })
  );
  spies.push(request);

  await mountMenu();
  await press("k", { metaKey: true });
  expect(request).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "Couldn’t load workspaces."
  );
});
