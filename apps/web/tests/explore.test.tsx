import { beforeEach, expect, it, mock } from "bun:test";
import { drizzle } from "drizzle-orm/pg-proxy";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import * as schema from "@devorbyx/db/schema";

const repoId = "d1111111-1111-1111-1111-111111111111";
const updatedAt = "2026-01-01T12:00:00.000123Z";
const query = mock(async (_sql: string, _params: unknown[]): Promise<{ rows: unknown[][] }> => ({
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
const navigation = await import("next/navigation");
mock.module("next/navigation", () => ({ ...navigation, useRouter: () => ({ push: mock() }) }));

const { default: ExplorePage } = await import("@/app/explore/page");
const { default: ExploreRepoPage } = await import("@/app/explore/[repoId]/page");
const { ExploreIssuesSkeleton, ExploreResultsSkeleton } =
  await import("@/app/explore/explore-skeleton");

async function renderPage(page: React.ReactElement) {
  const stream = await renderToReadableStream(page);
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

async function renderExplore(searchParams: Record<string, string | string[] | undefined> = {}) {
  return renderPage(<ExplorePage searchParams={Promise.resolve(searchParams)} />);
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
  const href = html
    .match(/<a[^>]*aria-label="Next page"[^>]*href="([^"]+)"/)?.[1]
    ?.replaceAll("&amp;", "&");
  const next = new URL(href ?? "", "http://localhost");
  expect(next.pathname).toBe("/explore");
  expect(next.searchParams.get("cursor")).toBe(`${updatedAt},d1111111-1111-1111-1111-000000000002`);
  expect(next.searchParams.get("q")).toBe("acme");
  expect(next.searchParams.get("difficulty")).toBe("high");
});

it("renders a labeled GET form, tokenized focus rings, and tabular counts", async () => {
  const html = await renderExplore({ q: "acme", difficulty: "high" });
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html).toContain('method="get"');
  expect(html).toContain('data-testid="explore-search"');
  expect(html).toContain('<label for="explore-query"');
  expect(html).toMatch(/<input[^>]*id="explore-query"[^>]*name="q"[^>]*value="acme"/);
  expect(html).toContain('<label for="explore-difficulty"');
  expect(html).toMatch(/<select[^>]*id="explore-difficulty"[^>]*name="difficulty"/);
  expect(html).toContain('<option value="high" selected="">');
  const submit = html.match(/<button[^>]*type="submit"[^>]*>Search<\/button>/)?.[0];
  expect(submit).toBeDefined();
  const submitClasses = submit?.match(/\sclass="([^"]*)"/)?.[1].split(/\s+/);
  expect(submitClasses).toContain("bg-text");
  expect(submitClasses).toContain("text-bg");
  expect(html).toContain("has-focus-visible:ring-ring");
  expect(html).toContain("focus-visible:ring-ring");
  expect(html).toContain("border-input");
  expect(html).toContain("tabular-nums");
  expect(html).not.toMatch(/(?:bg|text|border)-\[#[\da-f]+\]/i);
});

it("shows a semantic empty state and omits pagination when there are no matches", async () => {
  query.mockResolvedValueOnce({ rows: [] });
  const html = await renderExplore({ q: "no matches" });
  expect(html).toContain('data-testid="explore-grid"');
  expect(html).toContain('data-testid="explore-empty"');
  expect(html).toContain('data-slot="empty-state"');
  expect(html).toMatch(/<h2[^>]*>No public repos match\.<\/h2>/);
  expect(html).not.toContain("Next page");
});

it("keeps the detail links and claim controls for scored issues", async () => {
  const orgId = "c1111111-1111-1111-1111-111111111111";
  query
    .mockResolvedValueOnce({ rows: [[repoId, orgId, "acme/project", true, false, true]] })
    .mockResolvedValueOnce({ rows: [["acme"]] })
    .mockResolvedValueOnce({
      rows: [
        ["open-id", "42", "Make it accessible", "open", null, '{"score":"high"}', updatedAt],
        ["claimed-id", "43", "Update docs", "open", "octocat", '{"score":"medium"}', updatedAt],
        ["unscored-id", "44", "Unscored issue", "open", null, null, updatedAt],
      ],
    });
  const html = await renderPage(await ExploreRepoPage({ params: Promise.resolve({ repoId }) }));
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html).toContain('aria-label="Breadcrumb"');
  expect(html).toContain('aria-current="page"');
  expect(html).toContain(`href="/dashboard/acme/repos/${repoId}/issues"`);
  expect(html).toContain('data-testid="claim-issue-list"');
  expect(html).toContain("Sponsored compute");
  expect(html).toContain("Make it accessible");
  expect(html).toContain("AI: high");
  expect(html).toContain("claimed by @octocat");
  expect(html).toMatch(/<button[^>]*data-testid="claim-button"[^>]*>Claim<\/button>/);
  expect(html).toMatch(
    /<button(?=[^>]*disabled)(?=[^>]*data-testid="claim-button")[^>]*>Claimed<\/button>/
  );
  expect(html).not.toContain("Unscored issue");
});

it("uses EmptyState when the repository has no scored open issues", async () => {
  query
    .mockResolvedValueOnce({ rows: [[repoId, "org-id", "acme/project", true, false, false]] })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [] });
  const html = await renderPage(await ExploreRepoPage({ params: Promise.resolve({ repoId }) }));
  expect(html).toContain('data-testid="claim-empty"');
  expect(html).toContain('data-slot="empty-state"');
  expect(html).toContain("No AI-scored open issues on this repo yet.");
  expect(html).not.toContain('data-testid="claim-button"');
});

it.each([
  ["missing", []],
  ["private", [[repoId, "org-id", "acme/private", true, true, false]]],
  ["inactive", [[repoId, "org-id", "acme/inactive", false, false, false]]],
])("rejects a %s repository before loading any issue content", async (_case, rows) => {
  query.mockResolvedValueOnce({ rows });
  await expect(ExploreRepoPage({ params: Promise.resolve({ repoId }) })).rejects.toMatchObject({
    digest: "NEXT_HTTP_ERROR_FALLBACK;404",
  });
  expect(query).toHaveBeenCalledTimes(1);
});

it("announces both loading states and suppresses skeleton motion when requested", () => {
  for (const [element, label] of [
    [<ExploreResultsSkeleton />, "Loading repositories…"],
    [<ExploreIssuesSkeleton />, "Loading issues…"],
  ] as const) {
    const html = renderToStaticMarkup(element);
    expect(html).toContain('role="status"');
    expect(html).toContain(label);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("motion-reduce:animate-none");
  }
});

const themeCss = await Bun.file(new URL("../src/app/globals.css", import.meta.url)).text();

function luminance(hex: string) {
  const channels = [0, 2, 4].map(
    (offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
  );
  const [red, green, blue] = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  ) as [number, number, number];
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

it.each([":root", ".dark"])("meets text and control contrast on %s theme surfaces", (selector) => {
  const colors = themeCss.split(`${selector} {`)[1]?.split("}")[0] ?? "";
  const tokens = new Map(
    Array.from(colors.matchAll(/--([\w-]+): #([\da-f]{6});/gi), ([, key, value]) => [key, value])
  );
  function contrast(foreground: string, background: string) {
    const levels = [foreground, background].map((token) => {
      const hex = tokens.get(token);
      if (!hex) throw new Error(`Missing ${token} in ${selector}`);
      return luminance(hex);
    });
    return (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
  }

  for (const surface of ["bg", "surface"]) {
    for (const text of ["text", "text-muted", "danger"]) {
      expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
    }
    for (const control of ["accent", "border-control"]) {
      expect(contrast(control, surface)).toBeGreaterThanOrEqual(3);
    }
  }
  expect(contrast("on-accent", "accent")).toBeGreaterThanOrEqual(4.5);
});
