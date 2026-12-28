import { describe, expect, it, mock, spyOn, afterEach } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";
import { motion } from "motion/react";
import SignInPage from "../src/app/sign-in/page";
import { GET, POST } from "../src/app/api/auth/[...all]/route";
import { auth } from "../src/lib/auth";

const githubSignIn = {
  social: mock(async (_body: { provider: string; callbackURL: string }) => {}),
};
mock.module("@/lib/auth-client", () => ({ signIn: githubSignIn }));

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

  it.each([
    { plan: "free", callback: "/dashboard", expected: "/dashboard?plan=free" },
    {
      plan: "pro",
      callback: "/dashboard/acme?tab=repos&tag=a&tag=b#recent",
      expected: "/dashboard/acme?tab=repos&tag=a&tag=b&plan=pro#recent",
    },
    {
      plan: "javascript:void(0)",
      callback: "/dashboard?tab=repos&plan=arbitrary",
      expected: "/dashboard?tab=repos",
    },
    { plan: "enterprise", callback: "/dashboard", expected: "/dashboard" },
    { plan: "pro", callback: "//example.invalid", expected: "/dashboard?plan=pro" },
    { plan: "", callback: "https://example.invalid/?plan=pro", expected: "/dashboard" },
    { plan: "", callback: "/dashboard?plan=free", expected: "/dashboard?plan=free" },
  ])("returns to $expected after GitHub sign-in", async ({ plan, callback, expected }) => {
    const searchParams = new URLSearchParams({ plan, callbackUrl: callback });
    activeSpies.push(
      spyOn(navigation, "useSearchParams").mockReturnValue(
        searchParams as ReturnType<typeof navigation.useSearchParams>
      )
    );

    // Capture the rendered button's click handler without running a browser.
    type ButtonProps = React.ComponentProps<typeof motion.button>;
    const button = motion.button as unknown as {
      render: (props: ButtonProps, ref: React.Ref<HTMLButtonElement>) => React.ReactNode;
    };
    const render = button.render;
    let click: ButtonProps["onClick"];
    activeSpies.push(
      spyOn(button, "render").mockImplementation((props, ref) => {
        click = props.onClick;
        return render(props, ref);
      })
    );
    renderToString(React.createElement(SignInPage));

    // Exercise the real auth route and OAuth state; stand in for GitHub and the database.
    const { internalAdapter, socialProviders, options } = await auth.$context;
    const github = socialProviders.find((provider) => provider.id === "github")!;
    const now = new Date();
    const user = {
      id: "test-user",
      name: "Octocat",
      email: "octocat@example.test",
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    };
    const account = {
      id: "test-account",
      userId: user.id,
      providerId: "github",
      issuer: "local:oauth:github",
      accountId: "123",
      createdAt: now,
      updatedAt: now,
    };
    let verification: Awaited<ReturnType<typeof internalAdapter.createVerificationValue>>;
    activeSpies.push(
      spyOn(github, "createAuthorizationURL").mockImplementation(async ({ state }) => {
        const url = new URL("https://github.com/login/oauth/authorize");
        url.searchParams.set("state", state);
        return url;
      }),
      spyOn(github, "validateAuthorizationCode").mockResolvedValue({ accessToken: "test-token" }),
      spyOn(github, "getUserInfo").mockResolvedValue({
        user: { name: user.name, email: user.email, emailVerified: user.emailVerified },
        data: { id: 123 },
      }),
      spyOn(internalAdapter, "createVerificationValue").mockImplementation(async (value) => {
        verification = { ...value, id: "verification", createdAt: now, updatedAt: now };
        return verification;
      }),
      spyOn(internalAdapter, "findVerificationValue").mockImplementation(async () => verification),
      spyOn(internalAdapter, "deleteVerificationByIdentifier").mockResolvedValue(undefined),
      spyOn(internalAdapter, "findAccountOwnerByKey").mockResolvedValue({
        kind: "owned",
        user,
        account,
      }),
      spyOn(internalAdapter, "updateAccount").mockResolvedValue(account),
      spyOn(internalAdapter, "createSession").mockResolvedValue({
        id: "test-session",
        token: "test-session-token",
        userId: user.id,
        expiresAt: new Date(now.getTime() + 60_000),
        createdAt: now,
        updatedAt: now,
      })
    );

    const origin = new URL(String(options.baseURL)).origin;
    let signInResponse: Response | undefined;
    githubSignIn.social.mockImplementationOnce(async (body) => {
      signInResponse = await POST(
        new Request(`${origin}/api/auth/sign-in/social`, {
          method: "POST",
          headers: { origin, "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      );
    });

    expect(click).toBeDefined();
    await click?.({} as React.MouseEvent<HTMLButtonElement>);
    expect(signInResponse?.status).toBe(200);
    const { url } = (await signInResponse!.json()) as { url: string };
    const state = new URL(url).searchParams.get("state");
    expect(state).toBeTruthy();
    const cookies = signInResponse!.headers.getSetCookie().map((cookie) => cookie.split(";")[0]);
    const response = await GET(
      new Request(`${origin}/api/auth/callback/github?code=test-code&state=${state}`, {
        headers: { cookie: cookies.join("; ") },
      })
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(expected);
  });
});
