import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";
import { LegalConsentContent } from "../src/app/legal-consent/page";
import { StepOrg } from "../src/components/onboarding/self-serve/step-org";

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

  it("renders Legal Consent Page with compliance header, version badge, and doc links", () => {
    const html = renderToString(<LegalConsentContent />);

    expect(html).toContain("Terms of Service &amp; Privacy Policy");
    expect(html).toContain("Version v1.0.0");
    expect(html).toContain("/legal/terms");
    expect(html).toContain("/legal/privacy");
    expect(html).toContain("Accept &amp; Continue");
    expect(html).toContain("consent-tos-checkbox");
    expect(html).toContain("consent-privacy-checkbox");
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
