import { describe, expect, it } from "bun:test";
import { NextRequest } from "next/server";
import { renderToString } from "react-dom/server";
import { proxy } from "../src/proxy";
import { RecentActivityList } from "../src/components/users/recent-activity-list";
import { StatsGrid } from "../src/components/users/stats-grid";
import { hasActivity, type ProfileActivityItem } from "../src/lib/users/stats";

const mockActivities: ProfileActivityItem[] = [
  {
    id: "run-1-uuid",
    status: "completed",
    createdAt: "2026-08-01T12:00:00.000Z",
    repoFullName: "acme/web",
    issueTitle: "Fix login redirect",
    prUrl: "https://github.com/acme/web/pull/42",
    prNumber: 42,
  },
  {
    id: "run-2-uuid",
    status: "executing",
    createdAt: "2026-08-02T12:00:00.000Z",
    repoFullName: null,
    issueTitle: null,
    prUrl: null,
    prNumber: null,
  },
];

describe("Task 192: Contributor stats profile (public)", () => {
  it("serves /users/:username to unauthenticated viewers without redirect", async () => {
    const req = new NextRequest("http://localhost:3000/users/octocat");
    const res = await proxy(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("renders exact stat counts with factual labels", () => {
    const html = renderToString(
      <StatsGrid
        stats={{ issuesSolved: 7, totalPrsMerged: 12, aiAssistedPrsMerged: 9, runsTriggered: 20 }}
      />
    );
    expect(html).toContain("Issues solved");
    expect(html).toContain("PRs merged");
    expect(html).toContain("AI-assisted PRs merged");
    expect(html).toContain("Runs triggered");
    expect(html).toContain(">7<");
    expect(html).toContain(">12<");
    expect(html).toContain(">9<");
    expect(html).toContain(">20<");
    expect(html).not.toContain("score");
    expect(html).not.toContain("badge");
  });

  it("renders recent runs with repo names, PR links, and status", () => {
    const html = renderToString(<RecentActivityList activities={mockActivities} />);
    expect(html).toContain("Fix login redirect");
    expect(html).toContain("acme/web");
    expect(html).toContain("https://github.com/acme/web/pull/42");
    expect(html).toContain("PR #42");
    expect(html).toContain("Completed");
    expect(html).toContain("private repository");
  });

  it("renders encouraging empty state with no activity", () => {
    const html = renderToString(<RecentActivityList activities={[]} />);
    expect(html).toContain("AI-assisted contributions yet");
    expect(html).not.toContain("recent-activity-item");
  });

  it("hasActivity is false only when stats are zero and feed is empty", () => {
    expect(
      hasActivity(
        { issuesSolved: 0, totalPrsMerged: 0, aiAssistedPrsMerged: 0, runsTriggered: 0 },
        []
      )
    ).toBe(false);
    expect(
      hasActivity(
        { issuesSolved: 0, totalPrsMerged: 0, aiAssistedPrsMerged: 0, runsTriggered: 1 },
        []
      )
    ).toBe(true);
    expect(
      hasActivity(
        { issuesSolved: 0, totalPrsMerged: 0, aiAssistedPrsMerged: 0, runsTriggered: 0 },
        mockActivities
      )
    ).toBe(true);
  });
});
