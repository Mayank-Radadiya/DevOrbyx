import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import GlobalError from "../src/app/global-error";
import RootError from "../src/app/error";

describe("Global Error Boundary & Sentry Exception Tracking (Task 121)", () => {
  it("renders 500 Internal Server Error fallback UI with apology and retry button", () => {
    const testError = new Error("Test 500 Server Crash");
    (testError as unknown as { digest: string }).digest = "digest-err-456";

    const html = renderToString(
      React.createElement(GlobalError, {
        error: testError,
        reset: () => {},
      })
    );

    expect(html).toContain("500 — Internal Server Error");
    expect(html).toContain("We apologize for the inconvenience");
    expect(html).toContain("Try again");
    expect(html).toContain("Return to Dashboard");
    expect(html).toContain("digest-err-456");
  });

  it("renders RootError with retry and dashboard navigation", () => {
    const testError = new Error("Client component error");
    (testError as unknown as { digest: string }).digest = "digest-client-789";

    const html = renderToString(
      React.createElement(RootError, {
        error: testError,
        reset: () => {},
      })
    );

    expect(html).toContain("DevOrbyx ran into a problem");
    expect(html).toContain("digest-client-789");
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

    expect(html).toContain("500 — Internal Server Error");
  });
});
