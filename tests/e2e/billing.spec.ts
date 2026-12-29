import { expect, test } from "@playwright/test";
import { mockExternalApis } from "./helpers/mocks";

const billingState = "tests/e2e/.auth/billing.json";
const ssoEnterpriseState = "tests/e2e/.auth/sso.json";
const MOCK_CHECKOUT_URL = "https://checkout.stripe.com/c/pay/e2e-mock";

test.describe("billing (free plan org)", () => {
  test.use({ storageState: billingState });

  test.beforeEach(({ page }) => mockExternalApis(page));

  test("shows the current Free plan and Pro upsell", async ({ page }) => {
    await page.goto("/dashboard/billing-org/settings/billing");

    await expect(page.getByRole("heading", { name: /Billing & Subscription/ })).toBeVisible();
    await expect(
      page.locator('[data-slot="card-title"]').filter({ hasText: "Current Plan" })
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Upgrade to Pro" })).toBeVisible();
    // Free card is marked as the current plan.
    const freeCard = page.locator('[data-slot="badge"]').filter({ hasText: /^Free$/ });
    await expect(freeCard).toBeVisible();
  });

  for (const [route, title] of [
    ["billing", "Billing & Subscription"],
    ["budgets", "Budget caps"],
    ["costs", "LLM spend"],
  ] as const) {
    test(`${route} fits the workspace in both themes`, async ({ page }, testInfo) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 375, height: 900 });
      await page.goto(`/dashboard/billing-org/settings/${route}`);

      const workspace = page.locator("#workspace-content");
      await expect(page.getByRole("main")).toHaveCount(1);
      await expect(workspace.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(workspace.getByRole("heading", { level: 1, name: title })).toBeVisible();
      const breadcrumb = workspace.getByRole("navigation", { name: "Breadcrumb" });
      const orgLink = breadcrumb.getByRole("link", { name: "Billing Org" });
      await expect(orgLink).toBeVisible();
      if (route === "budgets") {
        await expect(workspace.getByText("Loading budget caps", { exact: true })).toHaveCount(0);
      }
      await page.keyboard.press("Tab");
      await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(workspace).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(orgLink).toBeFocused();
      await expect(orgLink).toHaveCSS("outline-style", "solid");

      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));
        for (const width of [375, 768, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
            ),
            `${colorScheme} ${route} at ${width}px`
          ).toBe(true);
          if (width === 375 || width === 1440) {
            await testInfo.attach(`${route}-${colorScheme}-${width}`, {
              body: await workspace.screenshot({ animations: "disabled" }),
              contentType: "image/png",
            });
          }
        }
      }
    });
  }

  test("upgrade redirects to Stripe checkout (mocked)", async ({ page }) => {
    await page.route("**/api/orgs/*/billing/checkout", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ url: MOCK_CHECKOUT_URL }),
      })
    );

    await page.goto("/dashboard/billing-org/settings/billing");
    await page.getByRole("button", { name: "Upgrade to Pro" }).click();

    await expect(page).toHaveURL(MOCK_CHECKOUT_URL);
    await expect(page.getByText("Mock Checkout", { exact: true })).toBeVisible();
  });

  test("free-plan org sees the SSO enterprise paywall", async ({ page }) => {
    await page.goto("/dashboard/billing-org/settings/sso");

    const paywall = page.getByTestId("sso-upgrade-paywall");
    await expect(paywall).toBeVisible();

    const upgradeLink = page.getByTestId("upgrade-billing-link");
    await expect(upgradeLink).toHaveAttribute("href", "/dashboard/billing-org/settings/billing");
    await expect(upgradeLink).toContainText("Upgrade to Enterprise");
  });
});

test.describe("billing (enterprise plan org)", () => {
  test.use({ storageState: ssoEnterpriseState });

  test.beforeEach(({ page }) => mockExternalApis(page));

  test("enterprise org gets SSO configuration instead of a paywall", async ({ page }) => {
    await page.goto("/dashboard/sso-enterprise/settings/sso");

    await expect(page.getByTestId("sso-settings-page")).toBeVisible();
    await expect(page.getByTestId("sso-upgrade-paywall")).toHaveCount(0);
  });
});
