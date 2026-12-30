import { describe, expect, it } from "bun:test";
import { renderToString } from "react-dom/server";
import TooManyRequestsPage from "../src/app/too-many-requests/page";
import { TooManyRequestsView } from "../src/components/rate-limit/too-many-requests-view";
import * as React from "react";

describe("Task 93: 'Too Many Requests' 429 Error UI Page", () => {
  it("renders the 429 page with proper title, friendly messaging, and support link", async () => {
    const pageJsx = await TooManyRequestsPage({
      searchParams: Promise.resolve({ retryAfter: "45" }),
    });
    const html = renderToString(pageJsx);

    // HTTP 429 & Title
    expect(html).toContain("HTTP 429");
    expect(html).toContain("Too Many Requests");
    expect(html).toContain("Rate Limit Exceeded");

    // Friendly explanation copy required by Task 93 brief
    expect(html).toContain(
      "You&#x27;ve been making too many requests. Please slow down and try again in a few minutes."
    );

    // Countdown / retry interval
    expect(html).toContain("Retry available in:");
    expect(html).toContain("45s");

    // Contact support button & report issue flow
    expect(html).toContain("Contact Support");
    expect(html).toContain("mailto:support@devorbit.com?subject=Rate%20Limit%20False%20Positive");

    // Navigation and retry buttons
    expect(html).toContain("Dashboard");
    expect(html).toContain("Retry Request");

    // Guidance on why rate limiting occurs
    expect(html).toContain("Why did this happen?");
    expect(html).toContain("High-frequency API requests or rapid page refreshes");
  });

  it("renders the completed cooldown on the server for retryAfter=0", async () => {
    const pageJsx = await TooManyRequestsPage({
      searchParams: Promise.resolve({ retryAfter: "0" }),
    });
    const html = renderToString(pageJsx);

    expect(html).toContain("Try Again Now");
    expect(html).not.toContain('role="progressbar"');
  });

  it("renders completed cooldown state when initialRetryAfter is 0", () => {
    const html = renderToString(React.createElement(TooManyRequestsView, { initialRetryAfter: 0 }));

    expect(html).toContain("Cool-down period completed");
    expect(html).toContain("Try Again Now");
  });
});
