import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { act, type ReactNode } from "react";
import type { Root } from "react-dom/client";

GlobalRegistrator.register();
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");
const { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } =
  await import("@/components/ui/select");
const { Button } = await import("@/components/ui/button");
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
async function mount(element: ReactNode) {
  await act(async () => root.render(element));
}
function get(selector: string) {
  const node = host.querySelector<HTMLElement>(selector);
  if (!node) throw new Error("Missing " + selector);
  return node;
}
async function press(key: string) {
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
    );
  });
}

function picker(changes: string[], value?: string) {
  return (
    <Select value={value} onValueChange={(next) => changes.push(next)}>
      <SelectTrigger aria-label="Time range" data-testid="range">
        <SelectValue placeholder="Choose" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="day">Day</SelectItem>
        <SelectItem value="week" disabled>
          Week
        </SelectItem>
        <SelectItem value="month" data-testid="month">
          Month
        </SelectItem>
        <SelectItem value="year">Year</SelectItem>
      </SelectContent>
    </Select>
  );
}

test("select moves the active descendant without committing until Enter, and Escape cancels", async () => {
  const changes: string[] = [];
  await mount(picker(changes));
  const trigger = get("button[aria-haspopup=listbox]");
  expect(trigger.getAttribute("aria-label")).toBe("Time range");
  expect(trigger.getAttribute("role")).toBe("combobox");
  expect(trigger.dataset.testid).toBe("range");
  expect(trigger.className.split(" ")).toContain("border-border-control");
  expect(trigger.className.split(" ")).toContain("focus-visible:ring-ring");
  const list = get("[role=listbox]");
  expect(trigger.getAttribute("aria-controls")).toBe(list.id);
  expect(list.getAttribute("aria-labelledby")).toBe(trigger.id);
  const active = () => document.getElementById(trigger.getAttribute("aria-activedescendant") ?? "");
  trigger.focus();
  await press("ArrowDown");
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(active()?.textContent).toBe("Day");
  await press("ArrowDown");
  expect(active()).toBe(get("[data-testid=month]"));
  await press("ArrowUp");
  expect(active()?.textContent).toBe("Day");
  await press("End");
  expect(active()?.textContent).toBe("Year");
  await press("Home");
  expect(active()?.textContent).toBe("Day");
  expect(changes).toEqual([]);
  await press("Enter");
  expect(changes).toEqual(["day"]);
  expect(trigger.textContent).toBe("Day");
  expect(document.activeElement).toBe(trigger);
  expect(get("[aria-selected=true]").textContent).toBe("Day");
  await press(" ");
  await press("m");
  expect(active()?.textContent).toBe("Month");
  await press("Escape");
  expect(changes).toEqual(["day"]);
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(trigger.hasAttribute("aria-activedescendant")).toBe(false);
  expect(list.getAttribute("aria-hidden")).toBe("true");
});

test("controlled select keeps the parent value and returns focus on pointer and Space selection", async () => {
  const changes: string[] = [];
  await mount(picker(changes, "year"));
  const trigger = get("button[aria-haspopup=listbox]");
  await act(async () => trigger.click());
  await act(async () => get("[data-testid=month]").click());
  expect(document.activeElement).toBe(trigger);
  expect(trigger.textContent).toBe("Year");
  await press("Enter");
  await press("Home");
  await press(" ");
  expect(changes).toEqual(["month", "day"]);
  expect(trigger.textContent).toBe("Year");
});

test("tabs move focus and selection together and label the active panel", async () => {
  const { Tabs, TabsList, TabsTrigger, TabsContent } = await import("@/components/ui/tabs");
  await mount(
    <Tabs defaultValue="logs">
      <TabsList aria-label="Run">
        <TabsTrigger value="logs">Logs</TabsTrigger>
        <TabsTrigger value="snapshots">Snapshots</TabsTrigger>
        <TabsTrigger value="cost">Cost</TabsTrigger>
      </TabsList>
      <TabsContent value="logs">Output</TabsContent>
      <TabsContent value="snapshots">Context</TabsContent>
      <TabsContent value="cost">Usage</TabsContent>
    </Tabs>
  );
  expect(get("[role=tablist]").getAttribute("aria-label")).toBe("Run");
  const selected = () => get("[role=tab][aria-selected=true]");
  await act(async () => selected().focus());
  for (const [key, label] of [
    ["ArrowRight", "Snapshots"],
    ["ArrowLeft", "Logs"],
    ["End", "Cost"],
    ["Home", "Logs"],
  ]) {
    await press(key);
    expect(document.activeElement).toBe(selected());
    expect(selected().textContent).toBe(label);
    expect(selected().className.split(" ")).toContain("focus-visible:ring-ring");
    const panel = get("[role=tabpanel]:not([hidden])");
    expect(selected().getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(selected().id);
  }
});

test("empty state describes the missing content and composes one working action", async () => {
  const { EmptyState } = await import("@/components/ui/empty-state");
  let clicked = false;
  await mount(
    <EmptyState
      title="No runs"
      description="Start a run to see it here."
      action={
        <Button
          onClick={() => {
            clicked = true;
          }}
        >
          Start run
        </Button>
      }
    />
  );
  expect(get("h2").textContent).toBe("No runs");
  expect(get("p").textContent).toBe("Start a run to see it here.");
  await act(async () => get("button").click());
  expect(clicked).toBe(true);
});

test("preserves button, input, badge, card and loading selectors", async () => {
  const { Badge } = await import("@/components/ui/badge");
  const { Input } = await import("@/components/ui/input");
  const { CardTitle } = await import("@/components/ui/card");
  await mount(
    <>
      <Button data-testid="wizard-next">Next</Button>
      <Button loading>Send invitation</Button>
      <Button disabled>Approve plan</Button>
      <Badge>Free</Badge>
      <CardTitle>Current Plan</CardTitle>
      <Input data-testid="run-title-input" aria-label="Email address" />
    </>
  );
  expect(get("button[data-testid=wizard-next]").textContent).toBe("Next");
  expect(get("button[disabled][data-loading]").textContent).toContain("Send invitation");
  expect(get("button[disabled]:not([data-loading])").textContent).toBe("Approve plan");
  expect(get("[data-slot=badge]").textContent).toBe("Free");
  expect(get("[data-slot=card-title]").textContent).toBe("Current Plan");
  expect(get("input[data-testid=run-title-input]").getAttribute("aria-label")).toBe(
    "Email address"
  );
  expect(get("[data-slot=input-control]").className.split(" ")).toContain(
    "has-focus-visible:ring-ring"
  );
  expect(get("[data-slot=input-control]").className.split(" ")).toContain("border-border-control");
});

test("the invitation label and errors stay associated, and Tab leaves without committing", async () => {
  const changes: string[] = [];
  await mount(
    <>
      <span id="invite-role-label">Role</span>
      <Select defaultValue="viewer" onValueChange={(value) => changes.push(value)}>
        <SelectTrigger
          data-testid="invite-role-trigger"
          aria-labelledby="invite-role-label"
          aria-invalid
          aria-describedby="invite-role-error"
        >
          <SelectValue placeholder="Select a role" />
        </SelectTrigger>
        <SelectContent>
          <div role="group" aria-label="Roles">
            <SelectItem value="viewer" data-testid="invite-role-viewer">
              Viewer
            </SelectItem>
            <SelectItem value="owner">Owner</SelectItem>
          </div>
        </SelectContent>
      </Select>
      <span id="invite-role-error">Choose a role</span>
      <Button>Cancel</Button>
    </>
  );
  const trigger = get("[data-testid=invite-role-trigger]");
  expect(trigger.getAttribute("aria-labelledby")).toBe("invite-role-label");
  expect(trigger.getAttribute("aria-describedby")).toBe("invite-role-error");
  expect(trigger.getAttribute("aria-invalid")).toBe("true");
  expect(get("[data-testid=invite-role-viewer]").tabIndex).toBe(-1);
  trigger.focus();
  await press("ArrowUp");
  await press("End");
  await press("Tab");
  // Happy DOM does not move focus automatically on a synthetic Tab keydown.
  await act(async () => get("[data-slot=button]").focus());
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(trigger.textContent).toBe("Viewer");
  expect(changes).toEqual([]);
});

test("both wrapped and unstyled fields keep a keyboard focus indicator", async () => {
  const { Input } = await import("@/components/ui/input");
  const { Textarea } = await import("@/components/ui/textarea");
  await mount(
    <>
      <Input unstyled aria-label="Search" />
      <Textarea unstyled aria-label="Notes" />
      <Textarea aria-label="Message" />
    </>
  );
  for (const label of ["Search", "Notes"]) {
    expect(get(`[aria-label=${label}]`).className).not.toMatch(/outline-(none|hidden)/);
  }
  const wrapper = get("[aria-label=Message]").parentElement;
  expect(wrapper?.className.split(" ")).toContain("has-focus-visible:ring-ring");
  expect(wrapper?.className.split(" ")).toContain("border-border-control");
});

test("native button keyboard semantics, link composition and disabled state survive styling", async () => {
  await mount(
    <>
      <Button>Invite Member</Button>
      <Button variant="link" render={<a href="/pricing" />} data-testid="upgrade-billing-link">
        Upgrade to Enterprise
      </Button>
      <Button disabled>Reject</Button>
    </>
  );
  const button = get("button:not([disabled])");
  button.focus();
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute("type")).toBe("button");
  expect(button.className.split(" ")).toContain("focus-visible:ring-ring");
  expect(button.textContent).toBe("Invite Member");
  expect(get("a[data-testid=upgrade-billing-link]").textContent).toBe("Upgrade to Enterprise");
  expect(get("button[disabled]").textContent).toBe("Reject");
});
