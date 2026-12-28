import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ApiKeysManager,
  formatDate,
  generateApiKeyFormSchema,
  isKeyExpired,
} from "@/components/settings/api-keys-manager";
import { toExpiryDays } from "@/components/settings/api-key-form";

const keyInput = { name: "  CI runner  ", scopes: ["read:repos"] };

describe("API key form", () => {
  it("trims names and defaults to a 90-day expiry", () => {
    expect(generateApiKeyFormSchema.parse(keyInput)).toEqual({
      name: "CI runner",
      scopes: ["read:repos"],
      expires_in_days: "90",
    });
  });

  it.each([
    ["30", 30],
    ["60", 60],
    ["90", 90],
    ["none", null],
  ] as const)("serializes the %s expiry choice", (selection, days) => {
    const data = generateApiKeyFormSchema.parse({ ...keyInput, expires_in_days: selection });
    expect(toExpiryDays(data.expires_in_days)).toBe(days);
  });

  it("rejects invalid expiry, empty scopes and unknown scopes", () => {
    expect(generateApiKeyFormSchema.safeParse({ ...keyInput, expires_in_days: "31" }).success).toBe(
      false
    );
    expect(generateApiKeyFormSchema.safeParse({ ...keyInput, scopes: [] }).success).toBe(false);
    expect(
      generateApiKeyFormSchema.safeParse({ ...keyInput, scopes: ["write:guardrails"] }).success
    ).toBe(false);
  });
});

describe("API key list", () => {
  it("handles invalid, missing, expired and future dates", () => {
    expect(formatDate("invalid")).toBe("");
    expect(formatDate(null)).toBe("");
    expect(formatDate(new Date(2026, 11, 28))).toBe("Dec 28, 2026");
    expect(isKeyExpired("invalid")).toBe(false);
    expect(isKeyExpired(null)).toBe(false);
    expect(isKeyExpired(new Date(Date.now() - 60_000))).toBe(true);
    expect(isKeyExpired(new Date(Date.now() + 60_000))).toBe(false);
  });

  it("renders key metadata with generation and revocation controls", () => {
    const html = renderToStaticMarkup(
      <ApiKeysManager
        orgId="acme"
        initialKeys={[
          {
            id: "ci-key",
            name: "CI runner",
            prefix: "do_org_abc",
            scopes: ["read:repos"],
            expiresAt: null,
            createdAt: new Date(2026, 11, 28),
          },
        ]}
      />
    );
    expect(html).toContain("CI runner");
    expect(html).toContain("do_org_abc");
    expect(html).toContain('data-testid="generate-api-key-trigger"');
    expect(html).toContain('data-testid="revoke-api-key-button-ci-key"');
    expect(html).not.toContain('data-testid="raw-api-key-value"');
  });
});

it("discards a secret that arrives after the generate dialog was dismissed", async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
  const { act } = await import("react");
  const { spyOn } = await import("bun:test");
  const dialog = await import("@/components/ui/dialog");
  const { fetch, Response } = globalThis;
  GlobalRegistrator.register({ url: "http://localhost" });
  Object.assign(globalThis, { fetch, Response });
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousActEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;

  const { createRoot } = await import("react-dom/client");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  // Emulate dialog visibility and dismissal without the portal and focus machinery.
  const DialogRoot = dialog.Dialog;
  const dialogs = spyOn(dialog, "Dialog").mockImplementation(({ children, open, onOpenChange }) => (
    <DialogRoot>
      {open && (
        <div data-dialog-open="true">
          <button
            type="button"
            aria-label="Close"
            onClick={(event) =>
              onOpenChange?.(false, {
                reason: "close-press",
                event: event.nativeEvent,
                trigger: event.currentTarget,
                cancel: () => undefined,
                allowPropagation: () => undefined,
                preventUnmountOnClose: () => undefined,
                isCanceled: false,
                isPropagationAllowed: false,
              })
            }
          />
          {typeof children !== "function" && children}
        </div>
      )}
    </DialogRoot>
  ));
  const content = spyOn(dialog, "DialogContent").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  const pending = Promise.withResolvers<Response>();
  const request = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(() => pending.promise, { preconnect: () => undefined })
  );

  const control = (selector: string) => {
    const button = document.querySelector<HTMLButtonElement>(selector);
    if (!button) throw new Error(`Missing control ${selector}`);
    return button;
  };

  try {
    await act(async () => root.render(<ApiKeysManager orgId="acme" />));
    await act(async () => control('[data-testid="generate-api-key-trigger"]').click());
    const name = document.querySelector<HTMLInputElement>(
      '[data-dialog-open="true"] [data-testid="api-key-name-input"]'
    );
    if (!name?.form) throw new Error("Missing API key form");
    const form = name.form;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        name,
        "CI runner"
      );
      name.dispatchEvent(new Event("input", { bubbles: true }));
      control('[data-testid="api-key-scope-checkbox-read:repos"]').click();
    });
    await act(async () => form.requestSubmit());
    expect(request).toHaveBeenCalledTimes(1);

    await act(async () => control('[data-dialog-open="true"] button[aria-label="Close"]').click());
    expect(document.querySelector('[data-dialog-open="true"]')).toBeNull();
    await act(async () =>
      pending.resolve(
        Response.json({
          id: "ci-key",
          name: "CI runner",
          prefix: "do_org_abc",
          scopes: ["read:repos"],
          expiresAt: null,
          createdAt: "2026-12-28T00:00:00Z",
          key: "do_org_example-secret",
        })
      )
    );
    expect(host.textContent).toContain("CI runner");

    await act(async () => control('[data-testid="generate-api-key-trigger"]').click());
    expect(document.querySelector('[data-testid="api-key-name-input"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="raw-api-key-value"]')).toBeNull();
  } finally {
    try {
      await act(async () => root.unmount());
    } finally {
      request.mockRestore();
      content.mockRestore();
      dialogs.mockRestore();
      environment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
      await GlobalRegistrator.unregister();
    }
  }
});
