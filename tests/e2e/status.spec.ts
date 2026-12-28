import { expect, test } from "@playwright/test";

test("public status page identifies the manual service baseline", async ({ page }, testInfo) => {
  await page.goto("/status");

  await expect(page.getByRole("heading", { name: "System Status" })).toBeVisible();
  await expect(page.getByText("Manual baseline", { exact: true })).toBeVisible();

  if (process.env.CI) {
    await testInfo.attach("status-page", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }
});
