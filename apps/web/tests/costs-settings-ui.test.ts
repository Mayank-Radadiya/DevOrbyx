import { afterEach, expect, it, spyOn } from "bun:test";
import { renderToString } from "react-dom/server";
import CostsSettingsPage from "../src/app/dashboard/[slug]/settings/costs/page";
import { db } from "../src/db";
import { auth } from "../src/lib/auth";

type Query = {
  from: () => Query;
  where: () => Query;
  leftJoin: () => Query;
  groupBy: () => Query;
  orderBy: () => Query;
  limit: () => Promise<unknown[]>;
  then: Promise<unknown[]>["then"];
};

const spies: Array<{ mockRestore: () => void }> = [];

afterEach(() => {
  spies.splice(0).forEach((spy) => spy.mockRestore());
});

async function renderCosts(data: unknown[][] = [[], [], [], []]) {
  const api = auth.api as unknown as { getSession: () => Promise<unknown> };
  spies.push(spyOn(api, "getSession").mockResolvedValue({ user: { id: "member" } }));
  const rows = [[{ id: "org", name: "Acme", slug: "acme" }], [{ role: "maintainer" }], ...data];
  const database = db as unknown as { select: () => Query };
  spies.push(
    spyOn(database, "select").mockImplementation(() => {
      const result = Promise.resolve(rows.shift() ?? []);
      const query: Query = {
        from: () => query,
        where: () => query,
        leftJoin: () => query,
        groupBy: () => query,
        orderBy: () => query,
        limit: () => result,
        then: result.then.bind(result),
      };
      return query;
    })
  );
  return renderToString(
    await CostsSettingsPage({ params: Promise.resolve({ slug: "acme" }) })
  ).replaceAll("<!-- -->", "");
}

it("shows actionable context for empty costs inside the workspace shell", async () => {
  const html = await renderCosts();
  expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  expect(html).not.toMatch(/<main[ >]/);
  expect(html).toContain("No recorded spend yet.");
  expect(html).toContain("Costs appear here once LLM calls are recorded.");
  expect(html).toContain("No budget caps configured.");
  expect(html).toContain("$0.0000");
  expect(html).not.toContain('data-testid="cost-series"');
});

it("renders labeled cost tables, the lazy chart and a capped budget meter", async () => {
  const html = await renderCosts([
    [{ repoId: "repo", repoName: "acme/project", totalSpend: "12.5", eventCount: 5 }],
    [{ runId: "run", issueTitle: "Add tests", runCost: "6", totalSpend: "5" }],
    [{ day: "2026-12-29", total: "12.5" }],
    [
      {
        id: "cap",
        capType: "per_repo_monthly",
        capAmount: "15",
        currentSpend: "12.5",
        repoName: "acme/project",
      },
    ],
  ]);
  expect(html).toContain("$12.5000");
  expect(html).toContain("$6.000000");
  expect(html).toContain('aria-labelledby="repository-spend"');
  expect(html).toContain('aria-labelledby="run-spend"');
  expect(html).toContain('data-testid="cost-series"');
  expect(html).toContain('aria-label="Spend for repo · acme/project · Per repo / monthly"');
  expect(html).toContain('aria-valuetext="12.5 USD spent of 15 USD"');
  expect(html).toContain("tabular-nums");
});
