import { expect, test } from "@playwright/test";

const orgId = "11111111-1111-1111-1111-111111111111";
const repoId = "aaaaaaaa-bbbb-cccc-dddd-111111111111";
const chatPath = `/dashboard/billing-org/repos/${repoId}/chat`;
const chatApi = `/api/orgs/${orgId}/repos/${repoId}/chat`;

test.use({ storageState: "tests/e2e/.auth/billing.json", reducedMotion: "reduce" });

test("repo chat keeps its landmarks, keyboard controls and layout in both themes", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto(chatPath);
  const workspace = page.locator("#workspace-content");
  const heading = workspace.getByRole("heading", { level: 1 });
  const history = workspace.getByRole("complementary", { name: "Chat history" });
  await expect(heading).toHaveText("Project Brain");
  await expect(workspace.getByRole("heading", { name: "Start a conversation" })).toBeVisible();
  await expect(history.getByRole("button", { name: "Start new chat" })).toBeVisible();
  await expect(page.getByRole("main")).toHaveCount(1);

  const created = await page.request.post(`${chatApi}/sessions`);
  expect(created.ok()).toBe(true);
  const { session } = (await created.json()) as { session: { id: string } };

  try {
    await page.route(`**${chatApi}`, async (route) => {
      const reply = "# Repository context\n\n```ts\nconst ready = true;\n```";
      await route.fulfill({
        headers: { "x-vercel-ai-data-stream": "v1" },
        contentType: "text/plain",
        body: `0:${JSON.stringify(reply)}\n`,
      });
    });
    await page.goto(`${chatPath}/${session.id}`);
    await expect(heading).toHaveText("Project Brain");
    await expect(history.locator('[aria-current="page"]')).toBeVisible();
    const composer = workspace.getByRole("textbox", { name: "Message Project Brain" });
    const send = workspace.getByRole("button", { name: "Send message" });
    await expect(send).toBeDisabled();
    await composer.fill("Where is repository context defined?");
    await page.keyboard.press("Tab");
    await expect(send).toBeFocused();
    await expect(send).not.toHaveCSS("box-shadow", "none");
    await page.keyboard.press("Enter");
    const log = workspace.getByRole("log", { name: "Chat messages" });
    await expect(log.getByRole("heading", { level: 2, name: "Repository context" })).toBeVisible();
    await expect(log.getByRole("button", { name: "Copy code" })).toBeVisible();
    await expect(heading).toHaveCount(1);

    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));
      for (const width of [375, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
          ),
          `${colorScheme} chat at ${width}px`
        ).toBe(true);
        if (width === 375 || width === 1440) {
          await testInfo.attach(`repo-chat-${colorScheme}-${width}`, {
            body: await page.screenshot({ animations: "disabled", fullPage: true }),
            contentType: "image/png",
          });
        }
      }
    }
  } finally {
    await page.request.delete(`${chatApi}/sessions/${session.id}`);
  }
});
