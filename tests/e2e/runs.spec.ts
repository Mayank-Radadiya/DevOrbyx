import net from "node:net";
import { expect, test } from "@playwright/test";
import { mockExternalApis } from "./helpers/mocks";

async function publishRedisEvent(channel: string, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const client = net.createConnection({ host: "127.0.0.1", port: 6379 }, () => {
      const payload = `*3\r\n$7\r\nPUBLISH\r\n$${Buffer.byteLength(channel)}\r\n${channel}\r\n$${Buffer.byteLength(message)}\r\n${message}\r\n`;
      client.write(payload);
    });
    client.on("data", () => {
      client.end();
      resolve();
    });
    client.on("error", reject);
  });
}

const billingState = "tests/e2e/.auth/billing.json";
const ORG_ID = "11111111-1111-1111-1111-111111111111";
const REPO_ID = "aaaaaaaa-bbbb-cccc-dddd-111111111111";
const RUN_AWAITING_ID = "11111111-aaaa-bbbb-cccc-111111111111";
const RUN_ACTIVE_ID = "22222222-aaaa-bbbb-cccc-222222222222";
const RUN_COMPLETED_ID = "33333333-aaaa-bbbb-cccc-333333333333";

test.describe.serial("AI Run Lifecycle & Dashboard Review (Task 136)", () => {
  test.use({ storageState: billingState });

  test.beforeEach(({ page }) => mockExternalApis(page));

  test("displays connected repository and issue triage metadata", async ({ page }) => {
    test.setTimeout(60000);
    await page.goto("/dashboard/billing-org");

    // Repository is listed in org overview
    const activatedRepos = page.getByTestId("overview-activated-repos");
    await expect(
      activatedRepos.getByRole("link", { name: /billing-org\/sample-repo/ })
    ).toBeVisible({
      timeout: 15000,
    });
    await expect(activatedRepos.getByText("Ready", { exact: true })).toBeVisible();

    // Visit the repo's issues page directly
    await page.goto(`/dashboard/billing-org/repos/${REPO_ID}/issues`);
    await expect(page.getByRole("heading", { name: /Issues/i })).toBeVisible({ timeout: 15000 });
    const issueRow = page.getByRole("row", { name: /Fix authentication timeout bug/ });
    await expect(issueRow).toBeVisible();
    const bugBadges = issueRow.getByText("bug", { exact: true });
    await expect(bugBadges).toHaveCount(2);
    await expect(bugBadges.nth(0)).toBeVisible();
    await expect(bugBadges.nth(1)).toBeVisible();
  });

  test("launches Start Run Wizard and fills run details", async ({ page }) => {
    test.setTimeout(60000);
    await page.goto(`/dashboard/billing-org/repos/${REPO_ID}/runs`);

    const startButton = page.getByTestId("start-run-button");
    await expect(startButton).toBeVisible({ timeout: 15000 });
    await startButton.click();

    const wizard = page.getByTestId("start-run-wizard");
    await expect(wizard).toBeVisible();

    const titleInput = page.getByTestId("run-title-input");
    await titleInput.fill("Automated E2E Test Run");

    const nextButton = page.getByTestId("wizard-next");
    await nextButton.click();

    // Step 2: Issue selection
    const searchInput = page.getByTestId("issue-search-input");
    await expect(searchInput).toBeVisible();

    const issueOption = page.locator('button[data-testid^="issue-option-"]').first();
    await expect(issueOption).toBeVisible({ timeout: 30000 });
    await issueOption.click();

    await page.getByTestId("wizard-next").click();

    // Step 3: Review step
    await expect(page.getByText(/Step 3 of 3/i)).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("Automated E2E Test Run")).toBeVisible();
    await expect(page.getByTestId("wizard-start")).toBeVisible();
  });

  test("renders work plan, pre-run cost estimation, and approval controls for awaiting_approval run", async ({
    page,
  }, testInfo) => {
    await page.goto(`/dashboard/billing-org/repos/${REPO_ID}/runs/${RUN_AWAITING_ID}`);

    // Status badge is Awaiting approval
    await expect(
      page.getByTestId("run-review-status").filter({ hasText: /^Awaiting approval$/ })
    ).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("model: gpt-4o").first()).toBeVisible();

    // Pre-flight cost estimate
    const costBanner = page.getByTestId("run-cost-estimate");
    await expect(costBanner).toBeVisible();
    await expect(costBanner).toContainText("Estimated cost:");

    // Work plan card
    await expect(page.getByText("Work Plan")).toBeVisible();
    await expect(page.getByText("Update session expiration and refresh token logic")).toBeVisible();
    await expect(page.getByText("1. Refactor session timeout duration")).toBeVisible();
    await expect(page.getByText("2. Add unit tests for expiration")).toBeVisible();
    await expect(page.getByText("Testing Strategy")).toBeVisible();
    await expect(page.getByText("Run vitest auth test suite")).toBeVisible();

    // Decision form with Approve and Reject actions
    const decisionForm = page.getByTestId("run-decision-form");
    await expect(decisionForm).toBeVisible();
    await expect(decisionForm.getByRole("button", { name: "Approve plan" })).toBeVisible();
    await expect(decisionForm.getByRole("button", { name: "Reject" })).toBeVisible();

    // Steering textarea
    await expect(page.getByPlaceholder(/Skip the database migration/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Regenerate with steering" })).toBeVisible();
    const workspace = page.locator("#workspace-content");
    await expect(workspace.getByRole("heading", { level: 1, name: "Run Review" })).toBeVisible();
    await expect(workspace.getByRole("main")).toHaveCount(0);
    await testInfo.attach("run-review-approval", {
      body: await page.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });

    for (const width of [375, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => workspace.evaluate((element) => element.scrollWidth <= element.clientWidth))
        .toBe(true);
      if (width === 375) {
        await testInfo.attach("run-review-approval-mobile", {
          body: await page.screenshot({ animations: "disabled" }),
          contentType: "image/png",
        });
      }
    }
  });

  test("renders live activity feed and context snapshots for active run", async ({ page }) => {
    const tokenPath = `/api/orgs/${ORG_ID}/repos/${REPO_ID}/runs/${RUN_ACTIVE_ID}/events/token`;
    // The first token POST can wait for Next dev to compile the API route.
    const [tokenResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" && new URL(response.url()).pathname === tokenPath
      ),
      page.goto(`/dashboard/billing-org/repos/${REPO_ID}/runs/${RUN_ACTIVE_ID}`),
    ]);
    expect(tokenResponse.status()).toBe(200);

    await expect(
      page.getByTestId("run-review-status").filter({ hasText: /^Executing$/ })
    ).toBeVisible({ timeout: 15000 });

    const activity = page.getByRole("tabpanel", { name: "Live Activity" });
    await expect(activity.getByText("Cloning repository into sandbox")).toBeVisible({
      timeout: 15000,
    });
    await expect(activity.getByText("Applying patch to src/auth/session.ts")).toBeVisible();
    await expect(activity.getByText("Running vitest test suite")).toBeVisible();

    // Task 136: Verify dynamic SSE delivery — wait for live connection, publish a real-time event via Redis, and assert DOM update
    await expect(page.getByTestId("live-activity-indicator")).toHaveClass(/bg-emerald-500/, {
      timeout: 15000,
    });
    const dynamicSummary = "Live SSE event: sandbox dynamic step update";
    const liveEvent = {
      id: "e2e-dynamic-event-001",
      run_id: RUN_ACTIVE_ID,
      org_id: ORG_ID,
      repo_id: REPO_ID,
      timestamp: new Date().toISOString(),
      event_type: "agent_step",
      summary_text: dynamicSummary,
      actor_id: "agent",
      cost_delta: 0.0005,
    };
    await publishRedisEvent(`run:${RUN_ACTIVE_ID}:events`, JSON.stringify(liveEvent));
    await expect(activity.getByText(dynamicSummary)).toBeVisible({ timeout: 15000 });

    // Switch to Snapshots tab
    const snapshotsTab = page.getByRole("tab", { name: /Snapshots/i });
    await expect(snapshotsTab).toBeVisible();
    await snapshotsTab.click();

    // Expand Step 1 accordion
    const step1Button = page.getByRole("button", { name: /Step 1/i });
    await expect(step1Button).toBeVisible();
    await step1Button.click();

    // Verify snapshot step 1 details within the selected panel.
    const snapshots = page.getByRole("tabpanel", { name: "Context Snapshots" });
    await expect(snapshots.getByText("system prompt")).toBeVisible();
    await expect(snapshots.getByText("You are an autonomous AI coding agent.")).toBeVisible();
    await expect(snapshots.getByText("src/auth/session.ts")).toBeVisible();
  });

  test("renders completed run status and GitHub PR link", async ({ page }) => {
    await page.goto(`/dashboard/billing-org/repos/${REPO_ID}/runs/${RUN_COMPLETED_ID}`);

    await expect(
      page.getByTestId("run-review-status").filter({ hasText: /^Completed$/ })
    ).toBeVisible({ timeout: 15000 });

    const prLink = page.getByTestId("run-pr-link");
    await expect(prLink).toBeVisible();
    await expect(prLink).toHaveAttribute(
      "href",
      "https://github.com/billing-org/sample-repo/pull/42"
    );
    await expect(prLink).toContainText("PR#42 ↗");
  });
});

test.describe("Claim tracking outside the owning organization", () => {
  test.use({ storageState: "tests/e2e/.auth/onboarding.json" });

  test("renders status and PR without loading run review or events", async ({ page }, testInfo) => {
    const eventsPath = `/api/orgs/${ORG_ID}/repos/${REPO_ID}/runs/${RUN_COMPLETED_ID}/events`;
    const eventRequests: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path === eventsPath || path === `${eventsPath}/token`) eventRequests.push(path);
    });

    await page.goto(`/track/${RUN_COMPLETED_ID}`);
    // The global cookie consent banner is outside the application's main content.
    const claim = page.getByRole("main").first();
    await expect(claim.getByRole("heading", { name: "My claim" })).toBeVisible();
    await expect(claim.getByText("Completed", { exact: true })).toBeVisible();
    await expect(claim.getByRole("link", { name: "Pull request #42" })).toHaveAttribute(
      "href",
      "https://github.com/billing-org/sample-repo/pull/42"
    );
    await expect(page.getByText("Context Snapshots")).toHaveCount(0);
    await expect(claim.getByRole("button")).toHaveCount(0);
    await testInfo.attach("claim-tracking", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    expect(eventRequests).toEqual([]);
  });
});
