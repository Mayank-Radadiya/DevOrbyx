import { expect, test } from "@playwright/test";

for (const [path, title, status] of [
  ["/wave-2-qa-definitely-missing", "Page Not Found", 404],
  ["/track/not-a-uuid", "Page Not Found", 404],
  ["/approve/preview-only", "Approve Run", 200],
  ["/reject/preview-only", "Reject Run", 200],
] as const) {
  test(`${path} has a contextual title`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(status);
    await expect(page).toHaveTitle(`${title} | DevOrbyx`);
  });
}

test("rejection actions and their focus rings fit the card", async ({ page }, testInfo) => {
  await page.goto("/ui-preview?screen=reject-link&state=populated&role=owner");
  const footer = page.locator("#preview-fixture [data-slot=card-footer]");
  const confirm = footer.getByRole("button", { name: "Confirm Rejection" });
  const cancel = footer.getByRole("link", { name: "Cancel" });
  await expect(confirm).toBeVisible();
  await expect(cancel).toBeVisible();

  for (const width of [375, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const fits = await footer.evaluate((element) => {
      const card = element.closest("[data-slot=card]")?.getBoundingClientRect();
      if (!card || document.documentElement.scrollWidth > window.innerWidth) return false;

      // The shared button uses a 2px ring with a 2px offset.
      return Array.from(element.children).every((control) => {
        const box = control.getBoundingClientRect();
        return (
          box.left - 4 >= card.left &&
          box.right + 4 <= card.right &&
          box.top - 4 >= card.top &&
          box.bottom + 4 <= card.bottom
        );
      });
    });
    expect(fits, `Action clearance at ${width}px`).toBe(true);

    if (process.env.CI && width === 768) {
      await cancel.focus();
      await expect(cancel).toBeFocused();
      await testInfo.attach("reject-confirmation-768", {
        body: await footer.screenshot({ animations: "disabled" }),
        contentType: "image/png",
      });
    }
  }
});
