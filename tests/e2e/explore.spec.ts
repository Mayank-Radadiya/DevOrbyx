import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { getTestEnv } from "./helpers/env";

async function expectNoHorizontalOverflow(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(width);
}

test("public Explore counts every open issue and filters before paginating", async ({
  page,
}, testInfo) => {
  const env = getTestEnv();
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl || new URL(databaseUrl).pathname !== `/${env.E2E_DB_NAME ?? "devorbyx_e2e"}`) {
    throw new Error("Explore fixtures require the Playwright test database");
  }
  const sql = postgres(databaseUrl, { max: 1 });
  const orgId = randomUUID();
  const repoId = randomUUID();
  const slug = `explore-${orgId}`;
  const repoName = `${slug}/scored`;
  try {
    await sql.begin(async (tx) => {
      await tx`insert into orgs (id, name, slug) values (${orgId}, 'Explore test', ${slug})`;
      await tx`
        insert into repos (org_id, github_repo_id, full_name, default_branch, updated_at)
        select ${orgId}::uuid, ${slug} || i, ${slug} || '/empty-' || i, 'main',
               '2026-01-01T00:00:00.000123Z'::timestamptz
        from generate_series(1, 51) as seq(i)
      `;
      await tx`
        insert into repos
          (id, org_id, github_repo_id, full_name, default_branch, updated_at, is_active, is_private)
        values
          (${repoId}, ${orgId}, ${slug}, ${repoName}, 'main', '2025-01-01', true, false),
          (gen_random_uuid(), ${orgId}, ${slug + "-p"}, ${slug + "/private"}, 'main', now(), true, true),
          (gen_random_uuid(), ${orgId}, ${slug + "-i"}, ${slug + "/inactive"}, 'main', now(), false, false)
      `;
      // Add the high score past the previous 500-row cap. Closed issues do not contribute.
      await tx`
        insert into issues
          (repo_id, github_issue_id, github_issue_number, title, author_github_username, state, ai_solvability)
        select ${repoId}::uuid, ${slug} || '/issue-' || i, i, 'Issue', 'octocat',
               (case when i = 624 then 'closed' else 'open' end)::issue_state,
               case when i >= 623 then '{"score":"high"}'::jsonb end
        from generate_series(1, 624) as seq(i)
      `;
      // Put the scored open issue inside the repository detail's 100-issue window.
      await tx`update issues set updated_at = now() + interval '1 minute'
        where repo_id = ${repoId} and github_issue_number = 623`;
    });

    const url = `/explore?q=${slug}`;
    await page.goto(url);
    const grid = page.getByTestId("explore-grid");
    const cards = grid.getByRole("link");
    await expect(cards).toHaveCount(50);
    await expect(cards.first()).toContainText("0 open issues");
    const firstPageIds = await cards.evaluateAll((links) =>
      links.map((link) => link.getAttribute("href"))
    );

    await page.getByRole("link", { name: "Next page" }).click();
    await expect(cards).toHaveCount(2);
    const nextPageIds = await cards.evaluateAll((links) =>
      links.map((link) => link.getAttribute("href"))
    );
    expect(nextPageIds.some((id) => firstPageIds.includes(id))).toBe(false);
    await expect(grid.getByRole("link", { name: new RegExp(repoName) })).toContainText(
      "623 open issues · 1 AI-solvable"
    );

    await page.goto(`${url}&difficulty=high`);
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText(repoName);
    await expect(cards.first()).toContainText("high 1");
    await expect(page.getByRole("link", { name: "Next page" })).toHaveCount(0);
    const search = page.getByLabel("Repository name", { exact: true });
    const difficulty = page.getByLabel("Difficulty", { exact: true });
    await expect(search).toHaveValue(slug);
    await expect(difficulty).toHaveValue("high");
    await search.focus();
    await page.keyboard.press("Tab");
    await expect(difficulty).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Search", exact: true })).toBeFocused();
    await testInfo.attach("explore-high-solvability", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    const widths = [375, 768, 1280, 1440];
    for (const width of widths) await expectNoHorizontalOverflow(page, width);

    await cards.first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Claim an issue" })).toBeVisible();
    await expect(page.getByTestId("claim-issue-list").getByTestId("claim-button")).toBeEnabled();
    for (const width of widths) {
      await expectNoHorizontalOverflow(page, width);
      if (width === 375) {
        await testInfo.attach("explore-issue-mobile", {
          body: await page.screenshot(),
          contentType: "image/png",
        });
      }
    }
  } finally {
    try {
      await sql`delete from orgs where id = ${orgId}`;
    } finally {
      await sql.end();
    }
  }
});
