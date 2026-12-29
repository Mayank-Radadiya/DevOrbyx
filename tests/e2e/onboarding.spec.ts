import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { mockExternalApis } from "./helpers/mocks";

const onboardingState = "tests/e2e/.auth/onboarding.json";
const createState = "tests/e2e/.auth/create.json";

test.describe("onboarding (authenticated, no orgs)", () => {
  test.use({ storageState: onboardingState });

  test.beforeEach(({ page }) => mockExternalApis(page));

  test("redirects a fresh user to the create-organization flow", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByTestId("step-org-name-input")).toBeVisible();
  });

  test("shows the Marketplace confirmation error without an installation", async ({
    page,
  }, testInfo) => {
    await page.goto("/dashboard/github/install");
    await expect(
      page.getByRole("heading", { name: "Create an organization for GitHub" })
    ).toBeVisible();
    await expect(
      page.getByRole("alert").filter({ hasText: "administers this installation" })
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Create organization" })).toHaveCount(0);
    await testInfo.attach("github-install-confirmation", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  });
});

test.describe("onboarding (authenticated, creates first organization)", () => {
  // Own org-less user: this test inserts an org, which would otherwise race the
  // redirect test above when browser projects run in parallel against one DB.
  test.use({ storageState: createState });

  test.beforeEach(({ page }) => mockExternalApis(page));

  test("creates an organization and lands in its workspace", async ({ page }, testInfo) => {
    const suffix = randomUUID().slice(0, 6);
    const name = `E2E Create Org ${suffix}`;
    const slug = `e2e-create-org-${suffix}`;

    await page.goto("/dashboard/new");

    // Refill until React hydration catches up: on WebKit the first fill can
    // land before listeners attach, leaving the derived slug empty.
    const nameInput = page.getByLabel("Organization Name");
    const slugInput = page.locator("#org-slug");
    await expect(async () => {
      await nameInput.fill(name);
      await expect(slugInput).toHaveValue(slug);
    }).toPass({ timeout: 15_000 });

    await page.getByRole("button", { name: "Create Organization" }).click();

    await expect(page).toHaveURL(new RegExp(`/dashboard/${slug}$`), { timeout: 15_000 });
    // Fresh orgs land in the workspace onboarding wizard (onboardingCompleted=false).
    await expect(page.getByRole("heading", { name: /Welcome to DevOrbyx/ })).toBeVisible();
    await expect(page.getByText(`Slug: ${slug}`)).toBeVisible();
    await testInfo.attach("workspace-onboarding-brand", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  });
});

test.describe("dashboard auth guard (unauthenticated)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("redirects anonymous visitors to sign-in", async ({ page }) => {
    await mockExternalApis(page);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/sign-in/);
  });
});
