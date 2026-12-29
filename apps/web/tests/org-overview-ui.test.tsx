import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import * as schema from "@devorbyx/db/schema";

const repo = { id: "repo-1", fullName: "acme/widgets", ingestionStatus: "ready" };
const run = {
  id: "run-1",
  repoId: repo.id,
  issueTitle: "Fix session timeout",
  status: "test_failed",
  createdAt: new Date("2026-06-01T12:00:00Z"),
};
const pageProps = { params: Promise.resolve({ slug: "acme" }) };

mock.module("@/lib/auth", () => ({
  getServerSession: async () => ({ user: { id: "member-1" } }),
}));
mock.module("@/db", () => ({
  ...schema,
  db: {
    select: () => ({
      from: (table: unknown) => {
        const query = {
          where: () => query,
          orderBy: () => query,
          innerJoin: () => query,
          leftJoin: () => query,
          limit: async () => {
            if (table === schema.orgs) return [{ id: "org-1", name: "Acme Workspace" }];
            if (table === schema.orgMemberships) return [{ id: "membership-1" }];
            if (table === schema.repos) return [repo];
            if (table === schema.runs) return [run];
            throw new Error("Unexpected overview query");
          },
        };
        return query;
      },
    }),
  },
}));

const { fetch, Response } = globalThis;
GlobalRegistrator.register({ url: "http://localhost" });
Object.assign(globalThis, { fetch, Response });
const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousActEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
environment.IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = await import("react-dom/client");
const { default: OverviewPage, generateMetadata } = await import("@/app/dashboard/[slug]/page");
const { OrgOverviewView } = await import("@/components/dashboard/org-overview-view");

let host: HTMLElement;
let root: Root;
let fetchMock: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;

beforeEach(() => {
  host = document.body.appendChild(document.createElement("main"));
  root = createRoot(host);
  fetchMock = spyOn(globalThis, "fetch");
});

afterEach(async () => {
  await act(async () => root.unmount());
  fetchMock.mockRestore();
  host.remove();
});

afterAll(async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  await GlobalRegistrator.unregister();
  Object.assign(globalThis, { fetch, Response });
});

function get(selector: string) {
  const element = host.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
}

test("renders the branded workspace overview, metrics and original destinations", async () => {
  fetchMock
    .mockResolvedValueOnce(
      Response.json({
        summary: {
          totalRuns: 12,
          prsOpened: 4,
          spendThisMonth: 0.25,
          totalPrReviews: 3,
          overallAiApprovalRate: 75,
          criticalViolations: 1,
        },
      })
    )
    .mockResolvedValueOnce(Response.json({ mostActive: [{ repoId: repo.id, ...repo }] }));

  const page = await OverviewPage(pageProps);
  await act(async () => root.render(page));

  expect(await generateMetadata(pageProps)).toEqual({
    title: "acme | DevOrbyx Dashboard",
    description: "Workspace overview for acme on DevOrbyx.",
  });
  expect(host.querySelector("main")).toBeNull();
  expect(host.querySelectorAll("h1")).toHaveLength(1);
  expect(get("h1[data-testid=overview-org-name]").textContent).toBe("Acme Workspace");
  expect(Array.from(host.querySelectorAll("h2"), (heading) => heading.textContent)).toEqual([
    "Activated repositories",
    "Recent runs",
    "Most active repositories",
  ]);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/orgs/org-1/metrics?days=30",
    "/api/orgs/org-1/metrics/top-repos",
  ]);
  const metrics = get("dl[data-testid=overview-stats]");
  expect(Array.from(metrics.querySelectorAll("dd"), (dd) => dd.textContent)).toEqual([
    "12",
    "4",
    "$0.2500",
    "3",
    "75%",
    "1",
  ]);
  expect(get("[data-testid=stat-approval-rate]").classList.contains("tabular-nums")).toBe(true);
  expect(get("dt").classList.contains("text-muted-foreground")).toBe(true);
  expect(get("dt svg").getAttribute("aria-hidden")).toBe("true");
  expect(get("[data-testid=overview-activated-repos] a").getAttribute("href")).toBe(
    "/dashboard/acme/repos/repo-1"
  );
  const ready = get("[data-testid=status-badge-ready]");
  expect(ready.textContent).toBe("Ready");
  expect(ready.classList.contains("text-success")).toBe(true);
  expect(ready.classList.contains("bg-surface")).toBe(true);
  expect(ready.className).not.toMatch(/(?:emerald|zinc|sky|amber)-\d/);
  const runLink = get("[data-testid=overview-recent-runs] a");
  expect(runLink.getAttribute("href")).toBe("/dashboard/acme/repos/repo-1/runs/run-1");
  expect(runLink.classList.contains("focus-visible:outline-ring")).toBe(true);
  expect(runLink.querySelector("time")?.dateTime).toBe(run.createdAt.toISOString());
  expect(
    get("[data-testid=overview-recent-runs] [data-slot=badge]").classList.contains("text-danger")
  ).toBe(true);
  expect(get("[data-testid=overview-top-repos] a").getAttribute("href")).toBe(
    "/dashboard/acme/repos/repo-1"
  );
});

test("replaces the metrics placeholder with an alert and keeps repository links usable", async () => {
  const summary = Promise.withResolvers<Response>();
  fetchMock
    .mockReturnValueOnce(summary.promise)
    .mockResolvedValueOnce(Response.json({ mostActive: [] }));
  await act(async () =>
    root.render(<OrgOverviewView orgId="org-1" slug="acme" activatedRepos={[repo]} />)
  );
  expect(get("[data-testid=overview-loading]").getAttribute("role")).toBe("status");
  expect(host.querySelectorAll("[data-testid=overview-loading] [data-slot=card]")).toHaveLength(6);

  await act(async () => summary.resolve(new Response(null, { status: 503 })));
  const alert = get("[data-testid=overview-error][role=alert]");
  expect(alert.textContent).toContain("Metrics unavailable.");
  expect(alert.textContent).toContain("Reload the page to try again.");
  expect(alert.classList.contains("text-danger")).toBe(true);
  expect(alert.classList.contains("bg-surface")).toBe(true);
  expect(host.querySelector("[data-testid=overview-loading]")).toBeNull();
  expect(get("[data-testid=overview-activated-repos] a").getAttribute("href")).toBe(
    "/dashboard/acme/repos/repo-1"
  );
});

test("offers exactly one keyboard-focusable action in an empty workspace", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json({}));
  await act(async () => root.render(<OrgOverviewView orgId="org-1" slug="acme" />));

  expect(get("[data-slot=empty-state] h2").textContent).toBe("No activity yet");
  expect(host.querySelectorAll("a,button")).toHaveLength(1);
  const action = get("[data-slot=empty-state] a");
  expect(action.textContent).toBe("Connect a repository");
  expect(action.getAttribute("href")).toBe("/dashboard/acme/repos/connect");
  for (const token of ["bg-primary", "text-primary-foreground", "focus-visible:ring-ring"]) {
    expect(action.classList.contains(token)).toBe(true);
  }
  action.focus();
  expect(document.activeElement).toBe(action);
});
