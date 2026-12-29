import { describe, expect, it, mock, spyOn, afterEach } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";
import * as button from "@/components/ui/button";
import SignInPage from "../src/app/sign-in/page";
import { GET, POST } from "../src/app/api/auth/[...all]/route";
import { auth } from "../src/lib/auth";

const githubSignIn = {
  social: mock(async (_body: { provider: string; callbackURL: string }) => {}),
};
mock.module("@/lib/auth-client", () => ({ signIn: githubSignIn }));

describe("Sign-in page", () => {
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

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    // The app layout supplies the main landmark.
    expect(html).not.toMatch(/<main\b|role="main"/);
    expect(html).not.toMatch(/#[\da-f]{3,8}(?![\da-f])/i);
    expect(html).toContain('aria-keyshortcuts="G"');
    expect(html).toContain("focus-visible:ring-ring");
    expect(html).not.toMatch(/demo|type="password"/i);
    expect(html).toContain("Terms of Service");
    expect(html).toContain("Privacy Policy");
  });

  it("displays error banner when error parameter is present in searchParams", () => {
    const searchParamsSpy = spyOn(navigation, "useSearchParams").mockReturnValue({
      get: (param: string) => (param === "error" ? "OAuthCallback" : null),
    } as unknown as ReturnType<typeof navigation.useSearchParams>);
    activeSpies.push(searchParamsSpy);

    const html = renderToString(React.createElement(SignInPage));

    expect(html).toContain('role="alert"');
    expect(html).toContain('id="github-auth-error"');
    expect(html).toContain('aria-describedby="github-auth-error"');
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
    const renderButton = button.Button;
    let click: button.ButtonProps["onClick"];
    activeSpies.push(
      spyOn(button, "Button").mockImplementation((props) => {
        click = props.onClick;
        return renderButton(props);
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

  it("announces the loading and retry states when the GitHub shortcut is used", async () => {
    const { GlobalRegistrator } = await import("@happy-dom/global-registrator");
    GlobalRegistrator.register({ url: "http://localhost:3000" });
    const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = environment.IS_REACT_ACT_ENVIRONMENT;
    environment.IS_REACT_ACT_ENVIRONMENT = true;

    const { createRoot } = await import("react-dom/client");
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    let rejectSignIn: (error: Error) => void = () => {};
    githubSignIn.social.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectSignIn = reject;
        })
    );
    activeSpies.push(
      spyOn(navigation, "useSearchParams").mockReturnValue(
        new URLSearchParams() as ReturnType<typeof navigation.useSearchParams>
      ),
      spyOn(console, "error").mockImplementation(() => {})
    );

    try {
      await React.act(async () => root.render(React.createElement(SignInPage)));
      const action = host.querySelector<HTMLButtonElement>('button[aria-keyshortcuts="G"]')!;
      expect(action.disabled).toBe(false);
      await React.act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "g" }));
      });
      expect(action.disabled).toBe(true);
      expect(host.querySelector('[role="status"]')?.textContent).toBe("Connecting to GitHub…");
      expect(
        action.querySelector("svg:last-child")?.classList.contains("motion-safe:animate-spin")
      ).toBe(true);

      await React.act(async () => rejectSignIn(new Error("Network unavailable")));
      const alert = host.querySelector('[role="alert"]')!;
      expect(alert.textContent).toContain("Failed to initialize GitHub authentication");
      expect(action.getAttribute("aria-describedby")).toBe(alert.id);
      expect(action.disabled).toBe(false);
      expect(action.textContent).toContain("Continue with GitHub");
    } finally {
      await React.act(async () => root.unmount());
      host.remove();
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
      await GlobalRegistrator.unregister();
    }
  });
});
