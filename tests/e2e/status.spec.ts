import { expect, test } from "@playwright/test";

test("public status page identifies the manual service baseline", async ({ page }, testInfo) => {
  await page.goto("/status");

  await expect(page.getByRole("heading", { name: "System Status" })).toBeVisible();
  await expect(page.getByText("Manual baseline", { exact: true })).toBeVisible();
  await expect(page.getByRole("main")).toHaveCount(1);
  const services = page.getByRole("region", { name: "Services" });
  await expect(services.getByRole("listitem")).toHaveCount(3);

  for (const width of [375, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(services).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
  }

  if (process.env.CI) {
    await testInfo.attach("status-page", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await page.setViewportSize({ width: 375, height: 900 });
    await testInfo.attach("status-page-mobile", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }
});
