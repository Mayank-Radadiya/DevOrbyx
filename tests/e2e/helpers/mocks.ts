import type { Page } from "@playwright/test";

/**
 * Blocks outbound calls to third-party providers (GitHub, OpenAI) so E2E runs
 * are fully offline — the app under test only talks to localhost.
 */
export async function mockExternalApis(page: Page): Promise<void> {
  await page.route(/(^|\.)githubusercontent\.com|api\.github\.com|api\.openai\.com/, (route) =>
    route.fulfill({ status: 200, body: "", contentType: "image/png" })
  );
  await page.route(/checkout\.stripe\.com/, (route) =>
    route.fulfill({
      status: 200,
      body: "<html><body>Mock Checkout</body></html>",
      contentType: "text/html",
    })
  );
}
