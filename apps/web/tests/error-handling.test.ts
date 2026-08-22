import { describe, expect, it, beforeEach, afterEach } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { getApiErrorMessage, handleApiError } from "../src/lib/utils/error-handler";
import { toastManager } from "../src/components/ui/toast";
import { ErrorState } from "../src/components/errors/error-state";
import NotFound from "../src/app/not-found";
import OrgNotFound from "../src/app/dashboard/[slug]/not-found";

type CapturedToast = { title: string; description?: string; type?: string };

const originalAdd = toastManager.add;
let captured: CapturedToast[] = [];

beforeEach(() => {
  captured = [];
  (toastManager as unknown as { add: unknown }).add = (toast: CapturedToast) => {
    captured.push(toast);
  };
});

afterEach(() => {
  (toastManager as unknown as { add: unknown }).add = originalAdd;
});

function jsonResponse(body: string, status = 400): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Task 87: getApiErrorMessage sanitization", () => {
  it("extracts a short server-provided error string", () => {
    expect(getApiErrorMessage({ error: "Slug already taken" }, "fallback")).toBe(
      "Slug already taken"
    );
  });

  it("falls back when error is missing, non-string, empty, or oversized", () => {
    const fallback = "safe fallback";
    expect(getApiErrorMessage({}, fallback)).toBe(fallback);
    expect(getApiErrorMessage(null, fallback)).toBe(fallback);
    expect(getApiErrorMessage("not-an-object", fallback)).toBe(fallback);
    expect(getApiErrorMessage({ error: 42 }, fallback)).toBe(fallback);
    expect(getApiErrorMessage({ error: "" }, fallback)).toBe(fallback);
    expect(getApiErrorMessage({ error: "x".repeat(201) }, fallback)).toBe(fallback);
  });

  it("never leaks stack traces or internal fields", () => {
    const leaky = { error: "ok", stack: "secret-stack", message: "internal" };
    const result = getApiErrorMessage(leaky, "fallback");
    expect(result).toBe("ok");
    expect(result).not.toContain("secret");
  });
});

describe("Task 87: handleApiError", () => {
  it("uses server error field from a failed Response and fires a destructive toast", async () => {
    const res = jsonResponse(JSON.stringify({ error: "Slug already taken" }), 409);
    const message = await handleApiError("Failed to create organization", res);

    expect(message).toBe("Slug already taken");
    expect(captured).toHaveLength(1);
    expect(captured[0].type).toBe("error");
    expect(captured[0].title).toBe("Failed to create organization");
    expect(captured[0].description).toBe("Slug already taken");
  });

  it("falls back to generic copy for non-JSON or error-less responses", async () => {
    const badJson = await handleApiError("Op failed", jsonResponse("<html>"));
    const noField = await handleApiError("Op failed", jsonResponse('{"detail":"x"}'));

    expect(badJson).toBe("Op failed. Please try again.");
    expect(noField).toBe("Op failed. Please try again.");
    expect(captured).toHaveLength(2);
    expect(captured.every((t) => t.type === "error")).toBe(true);
  });

  it("handles network failures (no source) and custom fallbacks", async () => {
    const network = await handleApiError("Failed to accept invitation");
    const custom = await handleApiError(
      "Failed to create organization",
      undefined,
      "A network error occurred. Please check your connection and try again."
    );

    expect(network).toBe("Failed to accept invitation. Please try again.");
    expect(custom).toBe("A network error occurred. Please check your connection and try again.");
  });

  it("accepts pre-parsed JSON bodies (response body already consumed)", async () => {
    const message = await handleApiError("Failed to update setting", { error: "Not allowed" });
    expect(message).toBe("Not allowed");
  });
});

describe("Task 87: ErrorState rendering", () => {
  it("renders title, safe description, retry button, and dashboard link", () => {
    const html = renderToString(
      React.createElement(ErrorState, {
        onRetry: () => {},
      })
    );
    expect(html).toContain("Something went wrong");
    expect(html).toContain("Try again");
    expect(html).toContain("Return to Dashboard");
    expect(html).not.toContain("digest");
  });

  it("renders digest as an opaque correlation ID only", () => {
    const html = renderToString(
      React.createElement(ErrorState, {
        digest: "abc123",
        onRetry: () => {},
      })
    );
    expect(html).toContain("abc123");
    expect(html).toContain("Error ID");
  });
});

describe("Task 87: not-found pages", () => {
  it("root not-found renders 404 with return-to-dashboard action", () => {
    const html = renderToString(React.createElement(NotFound));
    expect(html).toContain("404");
    expect(html).toContain("Page not found");
    expect(html).toContain("Return to Dashboard");
  });

  it("org-scoped not-found explains missing workspace", () => {
    const html = renderToString(React.createElement(OrgNotFound));
    expect(html).toContain("404");
    expect(html).toContain("Workspace not found");
    expect(html).toContain("do not have access");
  });
});
