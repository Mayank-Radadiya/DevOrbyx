import { expect, test } from "@playwright/test";

const orgApi = "**/api/orgs/11111111-1111-1111-1111-111111111111";
const repoId = "aaaaaaaa-bbbb-cccc-dddd-111111111111";

test.use({
  storageState: "tests/e2e/.auth/billing.json",
  reducedMotion: "reduce",
});

test("fits the workspace and exposes repository actions in both themes", async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    localStorage.setItem("theme", "system");
    localStorage.setItem("devorbit_cookie_consent", "rejected");
  });
  await page.emulateMedia({ colorScheme: "light" });
  await page.route(orgApi, (route) => route.fulfill({ json: { githubInstallationId: "42" } }));
  await page.route(`${orgApi}/repos`, (route) =>
    route.fulfill({
      json: [
        {
          id: repoId,
          githubRepoId: "999001",
          fullName: "billing-org/sample-repo",
          defaultBranch: "main",
          ingestionStatus: "ready",
        },
      ],
    })
  );
  await page.route(`${orgApi}/repos/available`, (route) => route.fulfill({ json: [] }));
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto("/dashboard/billing-org/repos/connect");

  const screen = page.getByTestId("repo-connect-container");
  const row = screen.getByTestId(`active-repo-row-${repoId}`);
  const disconnect = row.getByRole("button", { name: "Disconnect billing-org/sample-repo" });

  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(screen.getByRole("heading", { level: 1, name: "GitHub Connected" })).toBeVisible();
  await expect(row.getByText("Ready", { exact: true })).toBeVisible();
  await page.keyboard.press("/");
  await expect(screen.getByRole("textbox", { name: "Search active repos" })).toBeFocused();

  for (const [width, theme] of [
    [375, "light"],
    [768, "light"],
    [1280, "dark"],
    [1440, "dark"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
    await expect(disconnect).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
      )
    ).toBe(true);
    await testInfo.attach(`repo-connect-${width}-${theme}`, {
      body: await screen.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
  }

  await disconnect.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("alertdialog", { name: "Disconnect Repository" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleDescription(/billing-org\/sample-repo/);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Disconnect", exact: true })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(disconnect).toBeFocused();
});
