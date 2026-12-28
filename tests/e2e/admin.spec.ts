import { expect, test } from "@playwright/test";

test.use({ storageState: "tests/e2e/.auth/admin.json", reducedMotion: "reduce" });

for (const screen of [
  {
    path: "/admin/overview",
    heading: "Platform Telemetry & System Health",
    nav: "Platform Telemetry",
  },
  { path: "/admin/features", heading: "Feature Previews", nav: "Feature Previews" },
] as const) {
  test(`admin ${screen.nav} fits supported viewports in both themes`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await page.goto(screen.path);
    const main = page.getByRole("main");
    const nav = page.getByRole("navigation", { name: "Admin navigation" });
    await expect(main).toHaveCount(1);
    await expect(main.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(main.getByRole("heading", { level: 1, name: screen.heading })).toBeVisible();
    await expect(nav.getByRole("link", { name: screen.nav })).toHaveAttribute(
      "aria-current",
      "page"
    );

    if (screen.path === "/admin/features") {
      const table = main.getByRole("region", { name: "Global Flags", exact: true });
      const flag = table.getByRole("switch", { name: "Toggle feature flag admin-smoke-preview" });
      await expect(flag).toBeChecked();
      await expect(
        main.getByRole("switch", { name: /Toggle admin-smoke-preview for Admin Preview Org/ })
      ).not.toBeChecked();
      expect(await table.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
        true
      );
      await table.focus();
      await page.keyboard.press("Tab");
      await expect(flag).toBeFocused();
      await expect(flag).toHaveCSS("box-shadow", /rgb\(/);
      await expect(flag.locator('[data-slot="switch-thumb"]')).toHaveCSS(
        "transition-property",
        "none"
      );
    } else {
      await expect(main.getByRole("region", { name: "Platform KPIs" })).toBeVisible();
      await expect(main.getByTestId("tab-overview")).toHaveAttribute("aria-pressed", "true");
    }

    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));
      for (const width of [375, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          `${screen.nav} in ${colorScheme} at ${width}px`
        ).toBe(true);

        if (width === 375 || width === 1440) {
          await testInfo.attach(`admin-${colorScheme}-${width}`, {
            body: await page.screenshot({ animations: "disabled" }),
            contentType: "image/png",
          });
        }
      }
    }
  });
}
