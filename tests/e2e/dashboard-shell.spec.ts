import { expect, test } from "@playwright/test";

test.use({ storageState: "tests/e2e/.auth/billing.json" });

test("workspace controls fit at the mobile and desktop navigation breakpoint", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route("**/api/orgs", (route) => route.fulfill({ json: [] }));
  await page.goto("/dashboard/billing-org");

  const main = page.getByRole("main");
  await expect(main).toHaveCount(1);
  const skip = main.getByRole("link", { name: "Skip to main content" });
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(main.locator("#workspace-content")).toBeFocused();

  const mobile = page.getByTestId("mobile-nav");
  const menu = mobile.getByRole("button", { name: "Open navigation menu" });
  const drawer = page.getByTestId("mobile-nav-sheet");
  await expect(mobile).toBeVisible();
  await expect(page.getByTestId("app-sidebar")).toBeHidden();
  await menu.click();
  await expect(drawer.getByRole("link", { name: "Overview" })).toHaveAttribute(
    "aria-current",
    "page"
  );
  await expect(drawer.getByRole("link", { name: "Audit Logs" })).toBeAttached();
  await expect(drawer.getByRole("button", { name: "Sign Out" })).toBeVisible();
  await testInfo.attach("workspace-drawer-375", {
    body: await page.screenshot({ animations: "disabled" }),
    contentType: "image/png",
  });
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
    )
  ).toBe(true);

  await page.setViewportSize({ width: 768, height: 900 });
  await expect(mobile).toBeHidden();
  const desktop = page.getByTestId("app-sidebar");
  await expect(desktop.getByRole("link", { name: "Overview" })).toHaveAttribute(
    "aria-current",
    "page"
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
    )
  ).toBe(true);

  const search = page
    .getByTestId("app-header")
    .getByRole("button", { name: "Open command palette" });
  await search.focus();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Quick Navigation & Commands" });
  await expect(palette.getByTestId("command-menu-input")).toBeFocused();
  await expect(palette.getByText("No workspaces or repositories yet.")).toBeVisible();
  await testInfo.attach("workspace-command-menu-768", {
    body: await page.screenshot({ animations: "disabled" }),
    contentType: "image/png",
  });
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
});
