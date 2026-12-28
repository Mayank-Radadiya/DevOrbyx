import { beforeEach, expect, it, mock } from "bun:test";
import { drizzle } from "drizzle-orm/pg-proxy";
import { renderToStaticMarkup } from "react-dom/server";
import * as schema from "@devorbyx/db/schema";

const repoId = "d1111111-1111-1111-1111-111111111111";
const updatedAt = "2026-01-01T12:00:00.000123Z";
const query = mock(async (_sql: string, _params: unknown[]) => ({
  rows: [
    [repoId, "acme/project", false, updatedAt, "623", "610", "2", "1", "10"],
    [
      "b1111111-1111-1111-1111-111111111111",
      "acme/empty",
      false,
      updatedAt,
      "0",
      "0",
      "0",
      "0",
      "0",
    ],
  ],
}));

mock.module("@/db", () => ({ ...schema, db: drizzle(query) }));

const { default: ExplorePage } = await import("@/app/explore/page");

async function renderExplore(searchParams: Record<string, string | string[] | undefined> = {}) {
  return renderToStaticMarkup(await ExplorePage({ searchParams: Promise.resolve(searchParams) }));
}

beforeEach(() => query.mockClear());

it("fetches complete open-issue counts, including zero-issue repos, in one grouped statement", async () => {
  const html = await renderExplore();
  expect(query).toHaveBeenCalledTimes(1);
  const [sql, params] = query.mock.calls[0]!;
  expect(sql).toMatch(/left join "issues" on .*"issues"\."state" = \$\d+/);
  expect(params).toContain("open");
  expect(sql).toContain('group by "repos"."id"');
  expect(sql).toMatch(/count\("issues"\."id"\) filter \(where .*->> .+\)/);
  expect(params).toEqual(expect.arrayContaining(["high", "medium", "low"]));
  expect(sql).toContain("is not true");
  expect(params).not.toContain(500);
  expect(html).toContain("623 open issues · 613 AI-solvable");
  expect(html).toContain("0 open issues · 0 AI-solvable");
});

it("applies repo visibility and the high-score HAVING before fetching the page", async () => {
  await renderExplore({ difficulty: "high" });
  const [sql, params] = query.mock.calls[0]!;
  expect(sql).toMatch(/where .*"repos"\."is_active" = \$\d+ and "repos"\."is_private" = \$\d+/);
  expect(sql).toMatch(/having count\("issues"\."id"\) filter .* > 0 order by .* limit \$\d+/);
  expect(params.slice(-5)).toEqual(["open", true, false, "high", 51]);
});

it("binds literal percent, underscore, and backslash in the name search", async () => {
  await renderExplore({ q: "acme/%_\\'repo" });
  const [sql, params] = query.mock.calls[0]!;
  expect(sql).toMatch(/"repos"\."full_name" ilike \$\d+/i);
  expect(sql).not.toContain("'repo");
  expect(params).toContain("%acme/\\%\\_\\\\'repo%");
});

it("uses the exact timestamp and ID as a descending keyset, including timestamp ties", async () => {
  await renderExplore({ cursor: `${updatedAt},${repoId}` });
  const [sql, params] = query.mock.calls[0]!;
  expect(sql).toMatch(
    /\("repos"\."updated_at", "repos"\."id"\) < \(\$\d+::timestamptz, \$\d+::uuid\)/
  );
  expect(sql).toMatch(/order by "repos"\."updated_at" desc, "repos"\."id" desc/);
  expect(params).toEqual(expect.arrayContaining([updatedAt, repoId]));
});

it.each([
  ["malformed", "garbage"],
  ["invalid date", `2026-02-30T12:00:00.000123Z,${repoId}`],
  ["year zero", `0000-01-01T12:00:00.000123Z,${repoId}`],
  ["invalid ID", `${updatedAt},bad-id`],
  ["repeated", [`${updatedAt},${repoId}`, `${updatedAt},${repoId}`]],
] as const)("resets a %s cursor to the first page", async (_case, cursor) => {
  await renderExplore({ q: "acme", cursor: typeof cursor === "string" ? cursor : [...cursor] });
  const [sql, params] = query.mock.calls[0]!;
  expect(sql).not.toContain("::timestamptz");
  expect(params).toContain("%acme%");
  expect(params.at(-1)).toBe(51);
});

it("links to the next page with the last visible row and both filters", async () => {
  query.mockResolvedValueOnce({
    rows: Array.from({ length: 51 }, (_, index) => [
      `d1111111-1111-1111-1111-${String(51 - index).padStart(12, "0")}`,
      `acme/project-${index}`,
      false,
      updatedAt,
      "1",
      "1",
      "0",
      "0",
      "0",
    ]),
  });
  const html = await renderExplore({ q: "acme", difficulty: "high" });
  expect(html).toContain("acme/project-49");
  expect(html).not.toContain("acme/project-50");
  const href = html.match(/href="([^"]+)">Next page<\/a>/)?.[1]?.replaceAll("&amp;", "&");
  const next = new URL(href ?? "", "http://localhost");
  expect(next.pathname).toBe("/explore");
  expect(next.searchParams.get("cursor")).toBe(`${updatedAt},d1111111-1111-1111-1111-000000000002`);
  expect(next.searchParams.get("q")).toBe("acme");
  expect(next.searchParams.get("difficulty")).toBe("high");
});
