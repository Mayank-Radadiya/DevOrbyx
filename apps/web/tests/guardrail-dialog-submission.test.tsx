import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { GuardrailWithRepo } from "@/lib/validations/guardrail";

const { fetch, Response } = globalThis;
GlobalRegistrator.register();
Object.assign(globalThis, { fetch, Response });
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");
const { GuardrailsManagementView } =
  await import("@/components/guardrails/guardrails-management-view");

const rule: GuardrailWithRepo = {
  id: "existing-rule",
  orgId: "org",
  repoId: null,
  name: "Require review",
  description: "Require review before merging changes.",
  severity: "warning",
  isActive: true,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
  repo: null,
};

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

function mount(initialGuardrails: GuardrailWithRepo[]) {
  return act(async () => {
    root.render(
      <GuardrailsManagementView
        orgId="org"
        orgSlug="example"
        currentUserRole="maintainer"
        initialGuardrails={initialGuardrails}
        repos={[]}
      />
    );
  });
}

async function submitGuardrail() {
  const submit = document.querySelector<HTMLButtonElement>(
    '[data-testid="submit-guardrail-button"]'
  );
  if (!submit?.form) throw new Error("Missing guardrail form");
  const form = submit.form;
  await act(async () => form.requestSubmit(submit));
}

function mockSave(saved: GuardrailWithRepo) {
  return spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(async () => Response.json(saved), { preconnect: () => undefined })
  );
}

test("using a quick-start template submits a new guardrail with the template defaults", async () => {
  const name = "Zero Direct Database Mutations in Migrations";
  const request = mockSave({ ...rule, id: "new-rule", name, severity: "strict" });
  try {
    await mount([]);
    const template = Array.from(host.querySelectorAll("button")).find((button) =>
      button.textContent?.includes(name)
    );
    if (!template) throw new Error("Missing quick-start template");

    await act(async () => template.click());
    await submitGuardrail();

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "/api/orgs/org/guardrails",
      expect.objectContaining({ method: "POST" })
    );
    const payload = JSON.parse(String(request.mock.calls[0][1]?.body));
    expect(payload).toEqual({
      name,
      description: expect.stringContaining("Block any PR introducing DDL"),
      severity: "strict",
      repo_id: null,
      is_active: true,
    });
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(host.querySelector('[data-testid="edit-guardrail-button-new-rule"]')).toBeTruthy();
  } finally {
    request.mockRestore();
  }
});

test("editing a saved guardrail submits to its existing rule ID", async () => {
  const request = mockSave(rule);
  try {
    await mount([rule]);
    const edit = host.querySelector<HTMLButtonElement>(
      '[data-testid="edit-guardrail-button-existing-rule"]'
    );
    if (!edit) throw new Error("Missing edit guardrail button");

    await act(async () => edit.click());
    await submitGuardrail();

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "/api/orgs/org/guardrails/existing-rule",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({
          name: rule.name,
          description: rule.description,
          severity: rule.severity,
          repo_id: null,
          is_active: true,
        }),
      })
    );
  } finally {
    request.mockRestore();
  }
});
