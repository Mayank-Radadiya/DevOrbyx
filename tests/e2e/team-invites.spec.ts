import { expect, test } from "@playwright/test";
import { mockExternalApis } from "./helpers/mocks";

test.use({ storageState: "tests/e2e/.auth/billing.json" });

test("creates one pending email invitation from team settings", async ({ page }, testInfo) => {
  await mockExternalApis(page);
  await page.route("**/api/orgs/*/invites", (route) =>
    route.fulfill({
      status: 201,
      json: {
        id: "smoke-invite",
        email: "team-invite@example.com",
        role: "viewer",
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      },
    })
  );

  await page.goto("/dashboard/billing-org/settings/team");
  const inviteButton = page.getByRole("button", { name: "Invite Member", exact: true });
  await expect(inviteButton).toHaveCount(1);
  await inviteButton.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email address").fill("team-invite@example.com");
  await testInfo.attach("invitation-controls", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  const submitted = page.waitForRequest(
    (request) => request.method() === "POST" && /\/api\/orgs\/[^/]+\/invites$/.test(request.url())
  );
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  expect((await submitted).postDataJSON()).toEqual({
    email: "team-invite@example.com",
    role: "viewer",
  });
  const pendingRow = page.getByTestId("pending-invite-row").filter({
    hasText: "team-invite@example.com",
  });
  await expect(pendingRow).toHaveCount(1);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(pendingRow).toBeVisible();
  await testInfo.attach("pending-email-invitation", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});
