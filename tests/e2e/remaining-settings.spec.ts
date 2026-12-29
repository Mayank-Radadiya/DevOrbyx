import { expect, test } from "@playwright/test";

test.use({ storageState: "tests/e2e/.auth/billing.json" });

for (const [route, title] of [
  ["data", "Data & Retention"],
  ["github", "GitHub App Integration"],
  ["guardrails", "Custom AI Guardrails"],
] as const) {
  test(`${route} settings fit the workspace and support keyboard navigation`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.setViewportSize({ width: 375, height: 900 });
    await page.goto(`/dashboard/billing-org/settings/${route}`);

    const workspace = page.locator("#workspace-content");
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(workspace.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(workspace.getByRole("heading", { level: 1, name: title })).toBeVisible();

    const breadcrumb = workspace.getByRole("navigation", { name: "Breadcrumb" });
    const orgLink = breadcrumb.getByRole("link", { name: "Billing Org" });
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(workspace).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(orgLink).toBeFocused();
    await expect(orgLink).toHaveCSS("outline-style", "solid");
    await expect(orgLink).toHaveCSS("outline-width", "2px");
    await expect(orgLink).not.toHaveCSS("outline-color", "rgba(0, 0, 0, 0)");

    if (route === "data") {
      const trigger = workspace.getByRole("button", { name: "Delete all data" });
      await trigger.click();
      const dialog = page.getByRole("alertdialog", { name: "Delete all organization data?" });
      await expect(dialog.getByLabel("Organization slug confirmation")).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Delete all data" })).toBeDisabled();
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(trigger).toBeFocused();
    }

    if (route === "guardrails") {
      await workspace.getByRole("button", { name: "Create Guardrail", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Create Custom Guardrail" });
      await expect(dialog.getByLabel("Rule Name")).toBeVisible();
      await expect(dialog.getByLabel("Repository Scope")).toBeVisible();
      await expect(dialog.getByRole("group", { name: "Enforcement Severity" })).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel" }).click();
    }

    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
      for (const width of [375, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          `${route}, ${theme}, ${width}px`
        ).toBe(true);
      }
      await testInfo.attach(`${route}-${theme}`, {
        body: await workspace.screenshot({ animations: "disabled" }),
        contentType: "image/png",
      });
    }
  });
}
