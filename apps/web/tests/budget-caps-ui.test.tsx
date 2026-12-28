import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { expect, it, mock, spyOn } from "bun:test";
import * as navigation from "next/navigation";
import { act } from "react";
import { renderToString } from "react-dom/server";
import { BudgetCapsManager } from "../src/components/settings/budget-caps-manager";
import { BudgetCapsList, type BudgetCapRow } from "../src/components/settings/budget-caps-list";

const cap: BudgetCapRow = {
  id: "cap",
  capType: "per_repo_monthly",
  capAmount: "25",
  currentSpend: "30",
  repoId: "repo",
  repoName: "acme/project",
  issueId: null,
  issueNumber: null,
  issueTitle: null,
};

it("shows loading, empty, failed and populated budget list states", () => {
  const props = { caps: [], deletingId: null, loading: false, error: false, onDelete() {} };
  expect(renderToString(<BudgetCapsList {...props} loading />)).toContain("Loading budget caps");
  expect(renderToString(<BudgetCapsList {...props} />)).toContain("No caps configured yet.");
  const failed = renderToString(<BudgetCapsList {...props} error />);
  expect(failed).toContain('role="alert"');
  expect(failed).not.toContain("No caps configured yet.");

  const populated = renderToString(<BudgetCapsList {...props} caps={[cap]} />);
  expect(populated.replaceAll("<!-- -->", "")).toContain("$30.000000 of $25.00 spent");
  expect(populated).toContain('aria-label="Spend for Per repo / monthly · acme/project"');
  expect(populated).toContain('aria-valuemin="0"');
  expect(populated).toContain('aria-valuemax="100"');
  expect(populated).toContain('aria-valuenow="100"');
  expect(populated).toContain('aria-valuetext="30 USD spent of 25 USD"');
  expect(populated).toContain('aria-label="Delete cap"');
});

it("associates budget validation with its field and confirms a successful retry", async () => {
  GlobalRegistrator.register({ url: "http://localhost" });
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const refresh = mock(() => undefined);
  const router = spyOn(navigation, "useRouter").mockReturnValue({
    refresh,
  } as unknown as ReturnType<typeof navigation.useRouter>);
  let saved = false;
  let attempted = false;
  const request = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST" && !attempted) {
          attempted = true;
          return Response.json(
            {
              error: "Validation failed",
              details: { fieldErrors: { capAmount: ["Out of range"] } },
            },
            { status: 400 }
          );
        }
        if (init?.method === "POST") saved = true;
        return Response.json({ data: saved && String(url).endsWith("/budget-caps") ? [cap] : [] });
      },
      { preconnect() {} }
    )
  );

  try {
    await act(async () => root.render(<BudgetCapsManager orgId="acme" />));
    const amount = document.querySelector<HTMLInputElement>('input[type="number"]')!;
    const save = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Save cap"
    )!;
    expect(document.querySelector(`label[for="${amount.id}"]`)?.textContent).toBe("Amount (USD)");
    for (const [testId, label] of [
      ["cap-type-select", "Cap type"],
      ["cap-repo-select", "Repository"],
    ]) {
      const id = document
        .querySelector(`[data-testid="${testId}"]`)
        ?.getAttribute("aria-labelledby");
      expect(document.getElementById(id ?? "")?.textContent).toBe(label);
    }

    await act(async () => save.click());
    const error = document.getElementById(amount.getAttribute("aria-describedby") ?? "");
    expect(amount.getAttribute("aria-invalid")).toBe("true");
    expect(error?.textContent).toBe("Out of range");
    expect(error?.closest('[role="alert"]')).not.toBeNull();
    expect(JSON.parse(request.mock.calls.at(-1)?.[1]?.body?.toString() ?? "{}")).toEqual({
      capType: "per_repo_monthly",
      capAmount: 25,
    });

    await act(async () => save.click());
    expect(amount.hasAttribute("aria-invalid")).toBe(false);
    expect(amount.hasAttribute("aria-describedby")).toBe(false);
    expect(document.querySelector('[role="status"]')?.textContent).toBe("Saved budget cap.");
    expect(document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe(
      "100"
    );
    expect(refresh).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    router.mockRestore();
    request.mockRestore();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await GlobalRegistrator.unregister();
  }
});
