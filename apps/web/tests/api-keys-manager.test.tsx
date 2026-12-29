import { describe, expect, it, spyOn } from "bun:test";
import * as navigation from "next/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ApiKeysManager,
  formatDate,
  generateApiKeyFormSchema,
  isKeyExpired,
} from "@/components/settings/api-keys-manager";
import { db } from "@/db";
import { auth } from "@/lib/auth";
import OrgKeysPage from "@/app/dashboard/[slug]/settings/developer/api-keys/page";
import ProviderKeysPage from "@/app/dashboard/[slug]/settings/keys/page";
import OrgKeysLoading from "@/app/dashboard/[slug]/settings/developer/api-keys/loading";
import OrgKeysError from "@/app/dashboard/[slug]/settings/developer/api-keys/error";
import ProviderKeysLoading from "@/app/dashboard/[slug]/settings/keys/loading";
import ProviderKeysError from "@/app/dashboard/[slug]/settings/keys/error";
import { ByokKeysManager } from "@/components/settings/byok-keys-manager";
import { ApiKeySecretDisplay } from "@/components/settings/api-key-secret-display";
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

it("keeps key settings interactions accessible and discards a secret after dismissal", async () => {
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
  const clipboard = spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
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
    expect(name.labels?.[0]?.textContent).toContain("Key Name");
    expect(form.querySelector("fieldset legend")?.textContent).toContain("Scopes");
    expect(
      control('[data-testid="api-key-expiration-trigger"]').getAttribute("aria-labelledby")
    ).toBe("api-key-expiration-label");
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
    await act(async () => control('[data-dialog-open="true"] button[aria-label="Close"]').click());
    await act(async () => control('[aria-label="Revoke CI runner"]').click());
    expect(host.textContent).toContain("Revoke API Key");
    expect(host.textContent).toContain("Any integration using this key");
    await act(async () => control('[data-testid="cancel-revoke-api-key-button"]').click());
    expect(request).toHaveBeenCalledTimes(1);

    await act(async () =>
      root.render(
        <DialogRoot>
          <ApiKeySecretDisplay rawKey="do_org_example-secret" onDone={() => {}} />
        </DialogRoot>
      )
    );
    expect(control('[aria-label="Copy API key"]')).toBeDefined();
    await act(async () => control('[data-testid="copy-api-key-button"]').click());
    expect(clipboard).toHaveBeenCalledWith("do_org_example-secret");
    expect(host.querySelector('[role="status"]')?.textContent).toBe("API key copied to clipboard.");

    request.mockResolvedValueOnce(Response.json({ error: "unavailable" }, { status: 500 }));
    await act(async () => root.render(<ByokKeysManager key="failed" orgId="acme" />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "Provider keys could not be loaded"
    );
    request.mockResolvedValueOnce(Response.json({ data: [] }));
    await act(async () => {
      const retry = [...host.querySelectorAll("button")].find(
        (button) => button.textContent === "Retry"
      );
      if (!retry) throw new Error("Missing provider keys retry");
      retry.click();
    });
    expect(host.textContent).toContain("No provider keys configured");
    request.mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id: "provider-key",
            provider: "openai",
            isActive: true,
            updatedAt: "2026-12-28T00:00:00Z",
          },
        ],
      })
    );
    await act(async () => root.render(<ByokKeysManager key="ready" orgId="acme" />));
    expect(host.querySelector("table")?.textContent).toContain("Active");
    expect(control('[aria-label="Remove openai key"]')).toBeDefined();
  } finally {
    try {
      await act(async () => root.unmount());
    } finally {
      clipboard.mockRestore();
      request.mockRestore();
      content.mockRestore();
      dialogs.mockRestore();
      environment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
      await GlobalRegistrator.unregister();
    }
  }
});

describe("Key settings presentation", () => {
  it("renders the empty organization state with a generation action", () => {
    const html = renderToStaticMarkup(<ApiKeysManager orgId="acme" />);
    expect(html).toContain("No organization API keys");
    expect(html).toContain("Generate New Key");
    expect(html).not.toContain('data-testid="api-keys-table"');
  });

  const settingsRoutes = [
    [
      "Developer API Keys",
      "Organization API keys",
      OrgKeysPage,
      OrgKeysLoading,
      OrgKeysError,
      "maintainer",
    ],
    [
      "Provider keys",
      "Provider keys",
      ProviderKeysPage,
      ProviderKeysLoading,
      ProviderKeysError,
      "owner",
    ],
  ] as const;

  it.each(settingsRoutes)(
    "renders one %s heading without a nested main in all page states",
    async (title, errorTitle, Page, Loading, Error, role) => {
      const loading = renderToStaticMarkup(<Loading />);
      const error = renderToStaticMarkup(<Error retry={() => {}} />);
      for (const html of [loading, error]) {
        expect(html.match(/<h1\b/g)).toHaveLength(1);
        expect(html).not.toContain("<main");
      }
      expect(loading).toContain(`>${title}</h1>`);
      expect(error).toContain(`>${errorTitle}</h1>`);
      expect(loading).toContain('role="status"');
      expect(loading).toContain("[&amp;_[data-slot=skeleton]]:animate-none");
      expect(error).toContain('role="alert"');
      expect(error).toContain(">Try again</button>");

      type SettingsQuery = {
        from: () => SettingsQuery;
        where: () => SettingsQuery;
        limit: () => Promise<unknown[]>;
        orderBy: () => Promise<unknown[]>;
      };
      const rows = [[{ id: "org", name: "Acme", slug: "acme" }], [{ role }], []];
      const authApi = auth.api as unknown as { getSession: () => Promise<unknown> };
      const database = db as unknown as { select: () => SettingsQuery };
      const session = spyOn(authApi, "getSession").mockResolvedValue({ user: { id: "member" } });
      const query = spyOn(database, "select").mockImplementation(() => {
        const result = Promise.resolve(rows.shift() ?? []);
        const chain: SettingsQuery = {
          from: () => chain,
          where: () => chain,
          limit: () => result,
          orderBy: () => result,
        };
        return chain;
      });
      const router = spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>);
      try {
        const html = renderToStaticMarkup(
          await Page({ params: Promise.resolve({ slug: "acme" }) })
        );
        expect(html.match(/<h1\b/g)).toHaveLength(1);
        expect(html).toContain(`>${title}</h1>`);
        expect(html).not.toMatch(/<main\b/);
      } finally {
        router.mockRestore();
        query.mockRestore();
        session.mockRestore();
      }
    }
  );

  it("renders a password input, associated labels, and the initial provider-list loading state", () => {
    const html = renderToStaticMarkup(<ByokKeysManager orgId="acme" />);
    expect(html).toContain('id="byok-provider-label"');
    expect(html).toContain('aria-labelledby="byok-provider-label"');
    expect(html).toContain('for="byok-key"');
    expect(html).toContain('type="password"');
    expect(html).toContain("Loading configured provider keys");
    expect(html).not.toContain("No provider keys configured");
  });
});

it("meets key settings text and control contrast in both token themes", async () => {
  const css = await Bun.file(new URL("../src/app/globals.css", import.meta.url)).text();
  const luminance = (hex: string) => {
    const [r, g, b] = [0, 2, 4].map((start) => {
      const srgb = parseInt(hex.slice(start, start + 2), 16) / 255;
      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  for (const theme of [":root", ".dark"]) {
    const block = css.split(`${theme} {`)[1]?.split("}")[0] ?? "";
    const ratio = (left: string, right: string) => {
      const values = [left, right].map((token) => {
        const color = block.match(new RegExp(`--${token}: #([a-f0-9]{6});`, "i"))?.[1];
        if (!color) throw new Error(`Missing ${theme} token ${token}`);
        return luminance(color);
      });
      return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
    };
    for (const background of ["bg", "surface"]) {
      for (const foreground of ["text", "text-muted", "danger", "warning", "success"]) {
        expect(ratio(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
      for (const control of ["border-control", "accent"]) {
        expect(ratio(control, background)).toBeGreaterThanOrEqual(3);
      }
    }
    expect(ratio("on-accent", "accent")).toBeGreaterThanOrEqual(4.5);
    expect(ratio("bg", "danger")).toBeGreaterThanOrEqual(4.5);
  }
});
