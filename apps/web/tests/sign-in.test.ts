import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";
import SignInPage from "../src/app/sign-in/page";

describe("Sign-In Page Redesign (Theme-Adaptive Specular)", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  it("renders the focused minimalist sign-in card successfully", () => {
    const searchParamsSpy = spyOn(navigation, "useSearchParams").mockReturnValue({
      get: (param: string) => (param === "callbackUrl" ? "/dashboard" : null),
    } as unknown as ReturnType<typeof navigation.useSearchParams>);
    activeSpies.push(searchParamsSpy);

    const html = renderToString(React.createElement(SignInPage));

    // Brand and headline
    expect(html).toContain("DevOrbyx");
    expect(html).toContain("Welcome back");
    expect(html).toContain("Sign in to your DevOrbyx workspace");

    // Top Navigation and Primary CTA
    expect(html).toContain("Back to site");
    expect(html).toContain("Continue with GitHub");

    // Developer footprint & status
    expect(html).toContain("Autonomous Multi-Agent Mesh · Systems Online");
    expect(html).toContain("Terms of Service");
    expect(html).toContain("Privacy Policy");
  });

  it("displays error banner when error parameter is present in searchParams", () => {
    const searchParamsSpy = spyOn(navigation, "useSearchParams").mockReturnValue({
      get: (param: string) => (param === "error" ? "OAuthCallback" : null),
    } as unknown as ReturnType<typeof navigation.useSearchParams>);
    activeSpies.push(searchParamsSpy);

    const html = renderToString(React.createElement(SignInPage));

    expect(html).toContain("Authentication Alert");
    expect(html).toContain("GitHub authorization encountered an issue");
  });
});
