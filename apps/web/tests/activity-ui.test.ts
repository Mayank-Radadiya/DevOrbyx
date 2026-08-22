import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { ActivityCard } from "../src/components/activity/activity-card";
import {
  buildActivityPath,
  buildAiActionsRequestUrl,
  parseActivityFilters,
  safeGithubUrl,
  type AiActionEntry,
} from "../src/lib/activity";

const baseAction: AiActionEntry = {
  id: "a1000000-0000-0000-0000-000000000001",
  repoId: "r1000000-0000-0000-0000-000000000001",
  repoName: "acme/widgets",
  actionType: "pr_review",
  githubNumber: 142,
  githubUrl: "https://github.com/acme/widgets/pull/142",
  summary: "Logic looks sound; suggested extracting the retry helper.",
  status: "approved",
  createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), // 2h ago
};

function renderCard(overrides: Partial<AiActionEntry> = {}): string {
  return renderToString(
    React.createElement(ActivityCard, { action: { ...baseAction, ...overrides } })
  );
}

describe("Task 82: URL/filter state helpers", () => {
  it("Filter Query State Test: selecting a repo pushes ?repoId=<id> and fetches with it", () => {
    const filters = parseActivityFilters(new URLSearchParams("repoId=123"));
    expect(filters).toEqual({ page: 1, repoId: "123", actionType: "all" });

    const path = buildActivityPath("acme", { ...filters, page: 1 });
    // router.push receives exactly this path (page 1 / all-type stay clean)
    expect(path).toBe("/dashboard/acme/activity?repoId=123");

    // …and the API request built from that state carries the filter
    expect(buildAiActionsRequestUrl("org-1", filters)).toBe(
      `/api/orgs/org-1/ai-actions?limit=20&offset=0&repoId=123`
    );
  });

  it("action_type filter maps to the API's action_type param", () => {
    const url = buildAiActionsRequestUrl("org-1", {
      page: 2,
      repoId: "all",
      actionType: "pr_review",
    });
    expect(url).toBe(`/api/orgs/org-1/ai-actions?limit=20&offset=20&action_type=pr_review`);
  });

  it("pagination converts page to offset; defaults are clean", () => {
    expect(buildAiActionsRequestUrl("org-1", { page: 3, repoId: "all", actionType: "all" })).toBe(
      "/api/orgs/org-1/ai-actions?limit=20&offset=40"
    );
    expect(buildActivityPath("acme", { page: 4, repoId: "all", actionType: "all" })).toBe(
      "/dashboard/acme/activity?page=4"
    );
  });

  it("parses garbage page params back to 1", () => {
    expect(parseActivityFilters(new URLSearchParams("page=-5")).page).toBe(1);
    expect(parseActivityFilters(new URLSearchParams("page=abc")).page).toBe(1);
    expect(parseActivityFilters(new URLSearchParams()).actionType).toBe("all");
  });
});

describe("Task 82: safeGithubUrl sanitization", () => {
  it("allows plain https github.com URLs", () => {
    expect(safeGithubUrl("https://github.com/acme/widgets/pull/142")).toBe(
      "https://github.com/acme/widgets/pull/142"
    );
  });

  it("rejects javascript:, data:, and non-github hosts (poisoned ledger)", () => {
    expect(safeGithubUrl("javascript:alert(1)")).toBeNull();
    expect(safeGithubUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeGithubUrl("https://evil.example/pull/1")).toBeNull();
    expect(safeGithubUrl("not a url")).toBeNull();
  });
});

describe("Task 82: ActivityCard rendering", () => {
  it("renders type icon label, repo name, number, status badge, summary", () => {
    const html = renderCard();
    expect(html).toContain("PR Review");
    expect(html).toContain("acme/widgets");
    expect(html).toContain("#142");
    expect(html).toContain("Approved");
    expect(html).toContain("suggested extracting the retry helper");
  });

  it("Relative Time Test: renders '2h ago' via the shared date helper", () => {
    expect(renderCard()).toContain("2h ago");
  });

  it("View on GitHub opens sanitized https link in a new tab", () => {
    const html = renderCard();
    expect(html).toContain('href="https://github.com/acme/widgets/pull/142"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("drops the CTA entirely when github_url is poisoned instead of rendering it", () => {
    const html = renderCard({ githubUrl: "javascript:alert(1)" });
    expect(html).not.toContain("<a");
    expect(html).not.toContain("View on GitHub");
  });

  it("Orphaned Repository Test: falls back to Unknown Repository without crashing", () => {
    const html = renderCard({ repoName: null });
    expect(html).toContain("Unknown Repository");
    expect(html).toContain("#142");
  });

  it("issue triage renders issue styling and Triaged badge", () => {
    const html = renderCard({
      actionType: "issue_triage",
      status: "triaged",
      githubUrl: "https://github.com/acme/widgets/issues/7",
      githubNumber: 7,
    });
    expect(html).toContain("Issue Triage");
    expect(html).toContain("#7");
    expect(html).toContain("Triaged");
    expect(html).toContain('href="https://github.com/acme/widgets/issues/7"');
  });
});
