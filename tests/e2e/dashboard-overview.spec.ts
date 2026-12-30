import { expect, test } from "@playwright/test";

test.use({ storageState: "tests/e2e/.auth/billing.json", reducedMotion: "reduce" });

test("workspace overview retains its layout when metrics load and fits both themes", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const metrics = Promise.withResolvers<void>();
  await page.route(/\/api\/orgs\/[^/]+\/metrics\?days=30$/, async (route) => {
    await metrics.promise;
    await route.fulfill({ json: { summary: { totalRuns: 12, totalPrReviews: 4 } } });
  });
  await page.route(/\/api\/orgs\/[^/]+\/metrics\/top-repos$/, async (route) => {
    await metrics.promise;
    await route.fulfill({
      json: {
        mostActive: [
          {
            repoId: "aaaaaaaa-bbbb-cccc-dddd-111111111111",
            fullName: `billing-org/${"repository".repeat(10)}`,
            totalPrReviews: 4,
          },
        ],
      },
    });
  });
  await page.goto("/dashboard/billing-org");

  const workspace = page.locator("#workspace-content");
  const loading = workspace.getByTestId("overview-loading");
  const stats = workspace.getByTestId("overview-stats");
  const activated = workspace.getByTestId("overview-activated-repos");
  const repo = activated.getByRole("link", { name: /billing-org\/sample-repo/ }).first();
  let loadingHeight: number;
  let repoTop: number;
  try {
    await expect(workspace.getByRole("heading", { level: 1, name: "Billing Org" })).toBeVisible();
    await expect(loading).toBeVisible();
    await expect(loading.locator("[data-slot=skeleton]").first()).toHaveCSS(
      "animation-name",
      "none"
    );
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    loadingHeight = await loading.evaluate((element) => element.getBoundingClientRect().height);
    repoTop = await activated.evaluate((element) => element.getBoundingClientRect().top);
  } finally {
    metrics.resolve();
  }
  await expect(stats).toBeVisible();
  expect(await stats.evaluate((element) => element.getBoundingClientRect().height)).toBe(
    loadingHeight
  );
  expect(await activated.evaluate((element) => element.getBoundingClientRect().top)).toBe(repoTop);

  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(workspace.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page).toHaveTitle(/DevOrbyx/);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(workspace).toBeFocused();

  const approvals = workspace.getByRole("region", { name: "Approvals waiting" });
  const approval = approvals.getByRole("radio", { name: /Fix authentication timeout bug/ });
  await page.keyboard.press("Tab");
  await expect(approval).toBeFocused();
  await expect(approval).toBeChecked();

  const activityLinks = workspace.getByTestId("overview-recent-runs").getByRole("link");
  await expect(activityLinks).toHaveCount(3);
  for (const link of [
    approvals.getByRole("link", { name: "Review", exact: true }),
    workspace.getByRole("link", { name: "View run", exact: true }),
    workspace.getByRole("link", { name: "View costs", exact: true }),
    ...(await activityLinks.all()),
    repo,
  ]) {
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
  }
  await expect(repo).toHaveCSS("outline-style", "solid");

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));
    for (const width of [375, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
        ),
        `${colorScheme} overview at ${width}px`
      ).toBe(true);
      if (width === 375 || width === 1440) {
        await testInfo.attach(`overview-${colorScheme}-${width}`, {
          body: await page.screenshot({ animations: "disabled" }),
          contentType: "image/png",
        });
      }
    }
  }
});
