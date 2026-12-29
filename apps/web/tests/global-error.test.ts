import { GlobalRegistrator } from "@happy-dom/global-registrator";
import * as Sentry from "@sentry/nextjs";
import { describe, expect, it, mock, spyOn } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import GlobalError from "../src/app/global-error";
import RootError from "../src/app/error";

describe("Global Error Boundary & Sentry Exception Tracking (Task 121)", () => {
  it("renders a standalone document with a native reload button and safe copy", () => {
    const error = Object.assign(new Error("Test 500 Server Crash"), { digest: "digest-err-456" });

    const html = renderToString(React.createElement(GlobalError, { error }));

    expect(html).toContain('<html lang="en">');
    expect(html).toMatch(/<body\b/);
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html).toContain(">DevOrbyx could not load</h1>");
    expect(html).toContain("Try again or return to the dashboard.");
    expect(html).toMatch(/<button\b[^>]*\btype="button"[^>]*>Try again<\/button>/);
    expect(html).toContain("Return to Dashboard");
    expect(html).toContain('href="/dashboard"');
    expect(html).not.toContain(error.message);
    expect(html).not.toContain(error.digest);
  });

  it("reloads the document when Next provides reset and retry callbacks", async () => {
    GlobalRegistrator.register({ url: "http://localhost" });
    const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = environment.IS_REACT_ACT_ENVIRONMENT;
    environment.IS_REACT_ACT_ENVIRONMENT = true;
    const reload = spyOn(window.location, "reload").mockImplementation(() => {});
    const capture = spyOn(Sentry, "captureException").mockReturnValue("private-event-id");
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(document);
    const props = {
      error: new Error("Root layout failed"),
      reset: mock(() => {}),
      retry: mock(() => {}),
    };

    try {
      await React.act(async () => root.render(React.createElement(GlobalError, props)));
      const button = document.querySelector<HTMLButtonElement>("main button");
      expect(button?.type).toBe("button");
      await React.act(async () => button?.click());
      expect(reload).toHaveBeenCalledTimes(1);
      expect(props.reset).not.toHaveBeenCalled();
      expect(props.retry).not.toHaveBeenCalled();
      expect(document.body.textContent).not.toContain(props.error.message);
      expect(document.body.textContent).not.toContain("private-event-id");
    } finally {
      await React.act(async () => root.unmount());
      reload.mockRestore();
      capture.mockRestore();
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
      await GlobalRegistrator.unregister();
    }
  });

  it("renders RootError with retry and dashboard navigation", () => {
    const error = Object.assign(new Error("Client component error"), {
      digest: "digest-client-789",
    });

    const html = renderToString(
      React.createElement(RootError, {
        error,
        reset: () => {},
      })
    );

    expect(html).toContain("DevOrbyx ran into a problem");
    expect(html).not.toContain(error.message);
    expect(html).not.toContain(error.digest);
    expect(html).toContain("Try again");
    expect(html).toContain("Return to Dashboard");
  });

  it("renders successfully without crashing when error has no digest", () => {
    const plainError = new Error("Plain error");
    const html = renderToString(
      React.createElement(GlobalError, {
        error: plainError,
      })
    );

    expect(html).toContain(">DevOrbyx could not load</h1>");
    expect(html).not.toContain(plainError.message);
  });
});
