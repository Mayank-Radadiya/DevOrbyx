import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, expect, it, mock } from "bun:test";
import { act, createElement, useState } from "react";

GlobalRegistrator.register();
const reactEnv = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousActEnvironment = reactEnv.IS_REACT_ACT_ENVIRONMENT;
reactEnv.IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = await import("react-dom/client");
const { RepoDeactivateDialog } = await import("../src/components/repos/repo-deactivate-dialog");

afterAll(async () => {
  reactEnv.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  await GlobalRegistrator.unregister();
});

it("names the disconnect dialog and requires a separate confirmation", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const disconnect = mock(async () => {});
  const repo = {
    id: "repo-1",
    orgId: "org-1",
    githubRepoId: "1",
    fullName: "acme/project",
    defaultBranch: "main",
    isActive: true,
    isPrivate: false,
    isSponsored: false,
    sponsorOrgId: null,
    aiIssueTriageEnabled: true,
    aiPrReviewEnabled: true,
    ingestionStatus: "ready" as const,
    ingestionError: null,
    testCommand: null,
    lintCommand: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };

  function Example() {
    const [open, setOpen] = useState(false);
    return createElement(
      "div",
      null,
      createElement("button", { onClick: () => setOpen(true) }, "Disconnect repository"),
      open &&
        createElement(RepoDeactivateDialog, {
          deactivatingRepo: repo,
          isDeactivating: false,
          onDismiss: () => setOpen(false),
          handleDeactivateRepo: disconnect,
        })
    );
  }

  const dialog = () => document.querySelector('[data-testid="deactivate-dialog"]');

  try {
    await act(async () => root.render(createElement(Example)));
    const trigger = host.querySelector("button")!;
    await act(async () => {
      trigger.focus();
      trigger.click();
    });

    const popup = dialog()!;
    expect(popup.getAttribute("role")).toBe("alertdialog");
    expect(document.getElementById(popup.getAttribute("aria-labelledby")!)?.textContent).toBe(
      "Disconnect Repository"
    );
    expect(document.getElementById(popup.getAttribute("aria-describedby")!)?.textContent).toContain(
      repo.fullName
    );
    expect(disconnect).toHaveBeenCalledTimes(0);

    const cancel = popup.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-close"]')!;
    expect(cancel.textContent).toBe("Cancel");
    expect(document.activeElement).toBe(cancel);
    await act(async () => cancel.click());
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(disconnect).toHaveBeenCalledTimes(0);

    await act(async () => trigger.click());
    const confirm = dialog()!.querySelector<HTMLButtonElement>(
      '[data-testid="confirm-deactivate-btn"]'
    )!;
    expect(confirm.textContent).toBe("Disconnect");
    await act(async () => confirm.click());
    expect(disconnect).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
