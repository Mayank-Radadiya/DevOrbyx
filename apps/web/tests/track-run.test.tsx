import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as navigation from "next/navigation";
import type { AnyPgTable } from "drizzle-orm/pg-core";
import TrackRunPage from "@/app/track/[runId]/page";
import { RunReviewView } from "@/components/repos/run-review-view";
import {
  agentEventLogs,
  budgetCaps,
  db,
  orgMemberships,
  repos,
  runs,
  runSnapshots,
  type OrgRole,
} from "@/db";
import { auth } from "@/lib/auth";
import * as liveEvents from "@/lib/hooks/use-run-events";

const runId = "11111111-1111-4111-8111-111111111111";
const orgId = "22222222-2222-4222-8222-222222222222";
const repoId = "33333333-3333-4333-8333-333333333333";
const requesterId = "44444444-4444-4444-8444-444444444444";
const otherUser = "55555555-5555-4555-8555-555555555555";
const prUrl = "https://github.com/example/project/pull/12";

const run = {
  id: runId,
  orgId,
  repoId,
  triggeredByUserId: requesterId,
  status: "awaiting_approval",
  prUrl,
  prNumber: 12,
  plan: { summary: "private-plan" },
  planEditHistory: null,
  rejectionReason: null,
  modelName: "private-model",
  totalCost: "42.00",
  preflightReview: null,
};
const repo = {
  id: repoId,
  orgId,
  fullName: "example/project",
  isSponsored: false,
  sponsorOrgId: null,
};
const event = {
  id: "event",
  runId,
  orgId,
  repoId,
  timestamp: new Date("2026-01-01"),
  eventType: "tests_run",
  summaryText: "[test] private-test-and-log exit=0",
  actorId: null,
  costDelta: "1.00",
};
const snapshot = {
  stepNumber: 1,
  fullSystemPrompt: "private-system-prompt",
  fullUserPrompt: "private-user-prompt",
  retrievedRagChunks: ["private-rag-chunk"],
  rawLlmResponse: "private-model-output",
};

let userId: string | null;
let role: OrgRole | null;
const selects: { table: AnyPgTable; fields: string[] }[] = [];

beforeEach(() => {
  userId = otherUser;
  role = null;
  selects.length = 0;

  spyOn(auth.api, "getSession").mockImplementation((async () =>
    userId ? { user: { id: userId }, session: { userId } } : null) as typeof auth.api.getSession);
  spyOn(navigation, "useRouter").mockReturnValue({} as ReturnType<typeof navigation.useRouter>);
  spyOn(db, "select").mockImplementation(((fields: Record<string, unknown>) => ({
    from: (table: AnyPgTable) => {
      const keys = Object.keys(fields);
      selects.push({ table, fields: keys });
      const rows = new Map<AnyPgTable, Record<string, unknown>[]>([
        [runs, [{ ...run, repoOrgId: repo.orgId, run, repo }]],
        [repos, [repo]],
        [orgMemberships, role ? [{ orgId, role }] : []],
        [runSnapshots, [snapshot]],
        [agentEventLogs, [event]],
        [budgetCaps, [{ capAmount: "100", currentSpend: "33" }]],
      ]);
      const projected = (rows.get(table) ?? []).map((row) =>
        Object.fromEntries(keys.map((key) => [key, row[key]]))
      );
      const result = Object.assign(Promise.resolve(projected), {
        limit: async () => projected,
        orderBy: () => result,
      });
      const where = () => result;
      return { where, innerJoin: () => ({ where }) };
    },
  })) as unknown as typeof db.select);
});

afterEach(() => mock.restore());

const getPage = () => TrackRunPage({ params: Promise.resolve({ runId }) });

function expectOnlyTrackingQueries() {
  expect(selects.map(({ table }) => table)).not.toContain(runSnapshots);
  expect(selects.map(({ table }) => table)).not.toContain(agentEventLogs);
  expect(selects.map(({ table }) => table)).not.toContain(budgetCaps);
  expect(
    selects
      .filter(({ table }) => table === runs)
      .flatMap(({ fields }) => fields)
      .sort()
  ).toEqual(
    ["id", "prNumber", "prUrl", "repoId", "repoOrgId", "status", "triggeredByUserId"].sort()
  );
}

test("redirects a signed-out visitor before reading run data", async () => {
  userId = null;
  await expect(getPage()).rejects.toMatchObject({
    digest: expect.stringContaining("/sign-in?callbackUrl=/track/"),
  });
  expect(selects).toEqual([]);
});

test("returns 404 to a stranger before reading internal fields", async () => {
  await expect(getPage()).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  expectOnlyTrackingQueries();
});

test("renders the requester's status and PR without the review component or live event hook", async () => {
  userId = requesterId;
  const useRunEvents = spyOn(liveEvents, "useRunEvents");
  const fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 403 }));
  const page = await getPage();
  const html = renderToStaticMarkup(page);

  expect(html).toContain("Awaiting approval");
  expect(html).toContain(prUrl);
  expect(html).toContain("#12");
  expect(
    /private-|Context Snapshots|Live Activity|Steer the plan|Approve plan|>Reject<|Regenerate|<button/i.test(
      html
    )
  ).toBe(false);
  expect(
    JSON.stringify(page, (_key, value: unknown) =>
      isValidElement(value)
        ? {
            reviewView: value.type === RunReviewView ? "RunReviewView" : undefined,
            props: value.props,
          }
        : value
    )
  ).not.toMatch(
    /RunReviewView|initialEvents|testResults|snapshots|costEstimate|remainingBudget|planEditHistory|private-/
  );
  expect(useRunEvents).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expectOnlyTrackingQueries();
});

test.each([
  ["viewer", false],
  ["contributor", false],
  ["maintainer", true],
  ["owner", true],
] as const)(
  "keeps full review and role-specific decision controls for a %s",
  async (memberRole, canDecide) => {
    role = memberRole;
    const useRunEvents = spyOn(liveEvents, "useRunEvents");
    const html = renderToStaticMarkup(await getPage());

    expect(useRunEvents).toHaveBeenCalled();
    expect(html).toContain("Context Snapshots");
    expect(html.includes("Approve plan")).toBe(canDecide);
    expect(html.includes(">Reject<")).toBe(canDecide);
    expect(selects.map(({ table }) => table)).toEqual(
      expect.arrayContaining([runSnapshots, agentEventLogs, budgetCaps])
    );
  }
);

test("treats malformed run IDs as missing before querying the database", async () => {
  await expect(
    TrackRunPage({ params: Promise.resolve({ runId: "invalid" }) })
  ).rejects.toMatchObject({
    digest: "NEXT_HTTP_ERROR_FALLBACK;404",
  });
  expect(selects).toEqual([]);
});
