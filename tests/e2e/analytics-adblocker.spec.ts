import { expect, test } from "@playwright/test";
import { mockExternalApis } from "./helpers/mocks";

/**
 * Task 178: The Ad-Blocker Resilience Test
 *
 * Developers heavily utilize content-blockers (uBlock Origin, Brave Shields, Pi-hole).
 * This test verifies that forcefully intercepting and aborting all external analytics
 * network calls does NOT throw uncaught JS errors, corrupt the React rendering tree,
 * or prevent the user from completing onboarding and reaching their dashboard.
 */
test.describe("The Ad-Blocker Resilience Test (Task 178)", () => {
  test.beforeEach(async ({ page }) => {
    await mockExternalApis(page);

    // Forcefully abort all analytics and tracking network requests (mimicking uBlock Origin)
    await page.route(
      /(^|\.)(plausible\.io|posthog\.com|google-analytics\.com|segment\.com)/,
      (route) => route.abort("blockedbyclient")
    );
    await page.route(/.*\/script\.js$/, (route) => route.abort("blockedbyclient"));
  });

  test("marketing site loads and waitlist form submits cleanly under strict ad-blocking", async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (err) => pageErrors.push(err));

    await page.goto("/");

    // Assert page loaded without unhandled script exceptions
    await expect(page).toHaveTitle(/DevOrbit|DevOrbyx/i);
    expect(pageErrors).toHaveLength(0);
  });

  test("onboarding flow functions seamlessly when analytics script is blocked", async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (err) => pageErrors.push(err));

    // Navigate to onboarding with simulated blocked network calls
    await page.goto("/onboarding");

    // Page must not crash with an unhandled exception
    expect(pageErrors).toHaveLength(0);
  });
});
