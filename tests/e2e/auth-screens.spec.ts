import { expect, test, type Page, type TestInfo } from "@playwright/test";

async function captureThemes(page: Page, testInfo: TestInfo, screen: string) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));

    for (const width of [375, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
    }

    await testInfo.attach(`${screen}-${colorScheme}`, {
      body: await page.getByRole("main").screenshot(),
      contentType: "image/png",
    });
  }
}

test.describe("sign-in UI", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("keeps the GitHub action and legal links visible", async ({ page }, testInfo) => {
    await page.goto("/sign-in?plan=pro");
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome back");
    const signIn = page.getByRole("button", { name: "Continue with GitHub" });
    await expect(signIn).toBeEnabled();
    await expect(page.getByRole("link", { name: "Terms of Service" })).toHaveAttribute(
      "href",
      "/legal/terms"
    );
    await expect(page.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute(
      "href",
      "/legal/privacy"
    );
    await page.getByRole("button", { name: /Switch to (dark|light) mode/ }).focus();
    await page.keyboard.press("Tab");
    await expect(signIn).toBeFocused();
    await expect(signIn).not.toHaveCSS("box-shadow", "none");
    await captureThemes(page, testInfo, "sign-in");
  });
});

test.describe("legal consent UI", () => {
  test.use({ storageState: "tests/e2e/.auth/onboarding.json" });

  test("requires both agreements before continuing", async ({ page }, testInfo) => {
    await page.goto("/legal-consent");
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Terms of Service & Privacy Policy"
    );
    const submit = page.getByRole("button", { name: "Accept & Continue" });
    const terms = page.getByRole("checkbox", { name: /I accept the Terms of Service/ });
    const privacy = page.getByRole("checkbox", { name: /I accept the Privacy Policy/ });
    await expect(submit).toBeDisabled();
    await terms.focus();
    await page.keyboard.press("Space");
    await expect(terms).toBeChecked();
    await expect(submit).toBeDisabled();
    await page.keyboard.press("Tab");
    await expect(
      page.getByTestId("legal-consent-form").getByRole("link", { name: "Terms of Service" })
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(privacy).toBeFocused();
    await expect(privacy).not.toHaveCSS("box-shadow", "none");
    await page.keyboard.press("Space");
    await expect(privacy).toBeChecked();
    await expect(submit).toBeEnabled();
    await captureThemes(page, testInfo, "legal-consent");
  });
});
