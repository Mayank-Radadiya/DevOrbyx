import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { describe, expect, it, spyOn, beforeEach, afterEach, afterAll } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";
import LegalConsentPage from "../src/app/legal-consent/page";
import { StepOrg } from "../src/components/onboarding/self-serve/step-org";

GlobalRegistrator.register({ url: "http://localhost:3000" });
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");

afterAll(async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
  await GlobalRegistrator.unregister();
});

describe("Task 183: Legal Consent UI & Onboarding Wizard Integration", () => {
  let routerSpy: ReturnType<typeof spyOn>;
  let searchParamsSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION = "v1.0.0";

    routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
      push: () => {},
      replace: () => {},
      refresh: () => {},
      back: () => {},
      forward: () => {},
      prefetch: () => {},
    } as unknown as ReturnType<typeof navigation.useRouter>);

    searchParamsSpy = spyOn(navigation, "useSearchParams").mockReturnValue({
      get: (key: string) => {
        if (key === "callbackUrl") return "/dashboard/repos";
        return null;
      },
    } as unknown as ReturnType<typeof navigation.useSearchParams>);
  });

  afterEach(() => {
    routerSpy?.mockRestore();
    searchParamsSpy?.mockRestore();
  });

  it("renders the consent heading, version, legal links, and initial state", () => {
    const html = renderToString(<LegalConsentPage />);

    expect(html).toContain("Terms of Service &amp; Privacy Policy");
    expect(html).toContain("Version v1.0.0");
    expect(html).toContain("/legal/terms");
    expect(html).toContain("/legal/privacy");
    expect(html).toContain("Accept &amp; Continue");
    expect(html).toContain("consent-tos-checkbox");
    expect(html).toContain("consent-privacy-checkbox");
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).not.toMatch(/<main\b|role="main"/);
    expect(html).not.toMatch(/#[\da-f]{3,8}(?![\da-f])/i);
  });

  it("binds consent labels and keeps both choices available after a failed submission", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    let respond: (response: Response) => void = () => {};
    const response = new Promise<Response>((resolve) => {
      respond = resolve;
    });
    const fetchSpy = spyOn(globalThis, "fetch").mockReturnValue(response);

    function button(testId: string) {
      const element = host.querySelector<HTMLButtonElement>(`button[data-testid="${testId}"]`);
      if (!element) throw new Error(`Missing button ${testId}`);
      return element;
    }

    try {
      await React.act(async () => root.render(<LegalConsentPage />));
      const form = host.querySelector("form")!;
      const submit = button("consent-submit-button");
      const tos = button("consent-tos-checkbox");
      const privacy = button("consent-privacy-checkbox");

      expect(submit.disabled).toBe(true);
      await React.act(async () => form.dispatchEvent(new Event("submit", { bubbles: true })));
      const validationAlert = host.querySelector('[role="alert"]')!;
      expect(validationAlert.textContent).toContain("You must accept both");
      expect(form.querySelector("fieldset")?.getAttribute("aria-invalid")).toBe("true");
      expect(tos.getAttribute("aria-describedby")).toBe(validationAlert.id);
      expect(privacy.getAttribute("aria-describedby")).toBe(validationAlert.id);
      expect(fetchSpy).not.toHaveBeenCalled();

      for (const [choice, name] of [
        [tos, "Terms of Service"],
        [privacy, "Privacy Policy"],
      ] as const) {
        expect(choice.getAttribute("aria-checked")).toBe("false");
        expect(choice.classList.contains("focus-visible:ring-ring")).toBe(true);
        expect(
          [...host.querySelectorAll("label")].find(
            (label) => label.htmlFor === choice.id && label.textContent?.includes(name)
          )
        ).toBeDefined();
        choice.focus();
        expect(document.activeElement).toBe(choice);
        await React.act(async () => choice.click());
        expect(choice.getAttribute("aria-checked")).toBe("true");
        expect(choice.getAttribute("aria-describedby")).toBeNull();
        expect(submit.disabled).toBe(choice === tos);
      }

      await React.act(async () => form.dispatchEvent(new Event("submit", { bubbles: true })));
      expect(fetchSpy).toHaveBeenCalledWith("/api/users/me/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tosAccepted: true, privacyAccepted: true }),
      });
      expect(submit.disabled).toBe(true);
      expect(tos.disabled).toBe(true);
      expect(privacy.disabled).toBe(true);
      expect(host.querySelector('[role="status"]')?.textContent).toBe("Recording consent…");
      expect(submit.querySelector("svg")?.classList.contains("motion-safe:animate-spin")).toBe(
        true
      );

      await React.act(async () =>
        respond(Response.json({ error: "Please retry." }, { status: 500 }))
      );
      const alert = host.querySelector('[role="alert"]')!;
      expect(alert.textContent).toBe("Please retry.");
      expect(form.getAttribute("aria-describedby")).toBe(alert.id);
      expect(form.querySelector("fieldset")?.hasAttribute("aria-invalid")).toBe(false);
      expect(submit.disabled).toBe(false);
      expect(tos.disabled).toBe(false);
      expect(privacy.disabled).toBe(false);
      expect(tos.getAttribute("aria-checked")).toBe("true");
      expect(privacy.getAttribute("aria-checked")).toBe("true");
    } finally {
      fetchSpy.mockRestore();
      await React.act(async () => root.unmount());
      host.remove();
    }
  });

  it("renders StepOrg in Onboarding Wizard with ToS and Privacy Policy checkboxes", () => {
    const html = renderToString(<StepOrg initialOrg={null} onOrgCreated={() => {}} />);

    expect(html).toContain("Create your organization");
    expect(html).toContain("wizard-tos-checkbox");
    expect(html).toContain("wizard-privacy-checkbox");
    expect(html).toContain("/legal/terms");
    expect(html).toContain("/legal/privacy");
    expect(html).toContain("disabled"); // Submit button is disabled before checking checkboxes
  });
});
