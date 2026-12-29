import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import type { Root } from "react-dom/client";
import * as React from "react";
import { renderToString } from "react-dom/server";
import ActivityLoading from "../src/app/dashboard/[slug]/activity/loading";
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
  createdAt: "2026-08-20T18:30:00.000Z",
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

  it("renders the recorded time as a labeled UTC timestamp", () => {
    const html = renderCard();
    expect(html).toMatch(/datetime="2026-08-20T18:30:00\.000Z"/i);
    expect(html).toMatch(/<time[^>]*>Aug 20, 2026(?:,| at) 18:30(?:<!-- -->)? UTC<\/time>/);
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

describe("Activity route presentation", () => {
  it("inherits the shell landmark and shows one heading while loading", async () => {
    const page = await Bun.file(
      new URL("../src/app/dashboard/[slug]/activity/page.tsx", import.meta.url)
    ).text();
    const html = renderToString(React.createElement(ActivityLoading));
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(page + html).not.toMatch(/<main[ >]/);
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toContain('role="status" class="sr-only">Loading activity</p>');
    expect(html).toContain("[&amp;_[data-slot=skeleton]]:animate-none");
    expect(html).not.toContain("animate-shimmer");
  });

  it("uses the semantic danger badge, tabular figures and shared focus ring", () => {
    const html = renderCard({ status: "changes_requested" });
    expect(html).toContain("bg-tint-danger text-danger");
    expect(html).toContain("tabular-nums");
    expect(html).toContain("focus-visible:ring-ring");
    expect(html).not.toMatch(/text-muted-foreground\/|#[\da-f]{6}\b/i);
  });
});

describe("Activity feed interactions", () => {
  const environment = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
  };
  const previousActEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
  let host: HTMLDivElement;
  let root: Root;
  let routes: string[];
  let query: URLSearchParams;
  const spies: Array<{ mockRestore: () => void }> = [];

  beforeEach(async () => {
    const { fetch, Response } = globalThis;
    GlobalRegistrator.register();
    Object.assign(globalThis, { fetch, Response });
    environment.IS_REACT_ACT_ENVIRONMENT = true;
    const { createRoot } = await import("react-dom/client");
    const navigation = await import("next/navigation");

    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    routes = [];
    query = new URLSearchParams();
    spies.push(
      spyOn(navigation, "useRouter").mockReturnValue({
        push: (path) => routes.push(path),
        back: () => {},
        forward: () => {},
        refresh: () => {},
        replace: () => {},
        prefetch: () => {},
        bfcacheId: "activity",
      }),
      spyOn(navigation, "useSearchParams").mockImplementation(
        () => query as ReturnType<typeof navigation.useSearchParams>
      )
    );
  });

  afterEach(async () => {
    await React.act(async () => root.unmount());
    host.remove();
    for (const spy of spies.splice(0)) spy.mockRestore();
    await GlobalRegistrator.unregister();
  });

  afterAll(() => {
    environment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });

  async function renderFeed() {
    const { ActivityView } = await import("../src/components/activity/activity-view");
    await React.act(async () =>
      root.render(
        React.createElement(ActivityView, {
          organization: "Acme",
          orgId: "org-1",
          orgSlug: "acme",
          repos: [{ id: baseAction.repoId, fullName: "acme/widgets" }],
        })
      )
    );
  }

  function button(label: string) {
    const control = Array.from(host.querySelectorAll("button")).find(
      (node) => node.textContent === label || node.getAttribute("aria-label") === label
    );
    if (!control) throw new Error(`Missing activity control: ${label}`);
    return control;
  }

  it("announces loading and failure, then retries to the empty state", async () => {
    const pending = Promise.withResolvers<Response>();
    const request = spyOn(globalThis, "fetch")
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(Response.json({ actions: [] }));
    spies.push(request);

    await renderFeed();
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Loading activity");

    await React.act(async () => pending.resolve(new Response(null, { status: 503 })));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Unable to load activity");
    await React.act(async () => button("Retry").click());
    expect(request).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[data-slot="empty-state"]')?.textContent).toContain(
      "No AI activity yet"
    );
  });

  it("renders the ledger, changes pages, and resets pagination on keyboard filter selection", async () => {
    const pageResponse = () =>
      Response.json({ actions: [baseAction], pagination: { hasMore: true, total: 41 } });
    const request = spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(pageResponse())
      .mockResolvedValueOnce(pageResponse());
    spies.push(request);

    await renderFeed();
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(host.querySelector("h1")?.textContent).toBe("AI activity feed");
    expect(host.querySelector("main")).toBeNull();
    expect(host.querySelector('ul[aria-label="Recent AI actions"] > li')).toBeTruthy();
    expect(host.querySelector('nav[aria-label="Activity pagination"]')?.textContent).toContain(
      "Page 1 · 41 total"
    );
    expect(button("Previous").disabled).toBe(true);
    await React.act(async () => button("Next").click());
    expect(routes.at(-1)).toBe("/dashboard/acme/activity?page=2");

    query = new URLSearchParams("page=2");
    await renderFeed();
    expect(request).toHaveBeenLastCalledWith("/api/orgs/org-1/ai-actions?limit=20&offset=20");
    await React.act(async () => button("Previous").click());
    expect(routes.at(-1)).toBe("/dashboard/acme/activity");

    const trigger = button("Filter by repository");
    expect(trigger.className).toContain("focus-visible:ring-ring");
    trigger.focus();
    for (const key of ["End", "Enter"]) {
      await React.act(async () =>
        trigger.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
        )
      );
    }
    expect(document.activeElement).toBe(trigger);
    expect(routes.at(-1)).toBe(`/dashboard/acme/activity?repoId=${baseAction.repoId}`);

    request.mockResolvedValueOnce(Response.json({ actions: [] }));
    query = new URLSearchParams(`repoId=${baseAction.repoId}`);
    await renderFeed();
    expect(request).toHaveBeenLastCalledWith(
      `/api/orgs/org-1/ai-actions?limit=20&offset=0&repoId=${baseAction.repoId}`
    );
    expect(host.querySelector('[data-slot="empty-state"]')?.textContent).toContain(
      "No actions match these filters."
    );
    expect(button("Filter by action type").getAttribute("role")).toBe("combobox");
    await React.act(async () => button("Clear filters").click());
    expect(routes.at(-1)).toBe("/dashboard/acme/activity");
  });
});
