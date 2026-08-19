import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";
import SignInPage from "../src/app/sign-in/page";

describe("Sign-In Page Redesign (Technical-AI Minimalism)", () => {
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
    expect(html).toContain("DevOrbit");
    expect(html).toContain("Sign in to DevOrbit");
    expect(html).toContain("Autonomous multi-agent engineering platform.");

    // Primary CTA and email disclosure
    expect(html).toContain("Continue with GitHub");
    expect(html).toContain("or continue with email");

    // Quiet low-contrast trust footnote
    expect(html).toContain("Zero data retention · Isolated sandbox execution");

    // Verify removed dashboard clutter is absent
    expect(html).not.toContain("ENGINE OPERATIONAL");
    expect(html).not.toContain("AGENT ROUTER // ONLINE");
    expect(html).not.toContain("NEURAL_ATTENTION_MATRIX");
    expect(html).not.toContain("BYOK &amp; LOCAL LLM");
    expect(html).not.toContain("LATENT_SPACE");
  });

  it("displays error banner when error parameter is present in searchParams", () => {
    const searchParamsSpy = spyOn(navigation, "useSearchParams").mockReturnValue({
      get: (param: string) => (param === "error" ? "OAuthCallback" : null),
    } as unknown as ReturnType<typeof navigation.useSearchParams>);
    activeSpies.push(searchParamsSpy);

    const html = renderToString(React.createElement(SignInPage));

    expect(html).toContain("Authentication Error");
    expect(html).toContain("GitHub authorization encountered an issue");
  });
});
