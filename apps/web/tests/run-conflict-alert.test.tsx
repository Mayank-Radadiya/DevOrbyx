import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";
import { RunReviewView, type RunDetail } from "../src/components/repos/run-review-view";

function makeRun(overrides: Partial<RunDetail> = {}): RunDetail {
  return {
    id: "run_1",
    status: "paused_conflict_handoff",
    issueId: "issue_1",
    plan: null,
    planEditHistory: [],
    rejectionReason: 'CONFLICT_FILES::["src/a.ts"]::msg',
    modelName: null,
    totalCost: null,
    branchName: "devorbyx/fix-a",
    ...overrides,
  };
}

const baseProps = {
  orgId: "org_1",
  repoId: "repo_1",
  runId: "run_1",
  userRole: "maintainer" as const,
};

describe("RunReviewView", () => {
  let routerSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
      push: () => {},
      replace: () => {},
      refresh: () => {},
      back: () => {},
      forward: () => {},
      prefetch: () => {},
    } as unknown as ReturnType<typeof navigation.useRouter>);
  });

  afterEach(() => {
    routerSpy?.mockRestore();
  });

  it("shows file list, git instructions, and resolve + cancel buttons", () => {
    const html = renderToString(
      React.createElement(RunReviewView, { ...baseProps, initialRun: makeRun() })
    );
    expect(html).toContain('data-testid="run-conflict-alert"');
    expect(html).toContain("src/a.ts");
    expect(html).toContain("git fetch origin");
    expect(html).toContain("git checkout devorbyx/fix-a");
    expect(html).toContain("Mark resolved");
    expect(html).toContain("Cancel run");
    // Buttons wire to the Task 3 endpoints (no DOM click infra under bun test;
    // callbacks verified by inspection: resolve-conflict + cancel routes).
    expect(html).toContain("origin/main");
  });

  it("tolerates garbage rejectionReason without crashing or listing files", () => {
    const html = renderToString(
      React.createElement(RunReviewView, {
        ...baseProps,
        initialRun: makeRun({ rejectionReason: "CONFLICT_FILES::{{{not json" }),
      })
    );
    expect(html).toContain('data-testid="run-conflict-alert"');
    expect(html).not.toContain('data-testid="run-conflict-files"');
  });

  it("hides Mark resolved for non-decider roles but keeps Cancel", () => {
    const html = renderToString(
      React.createElement(RunReviewView, {
        ...baseProps,
        userRole: "viewer",
        initialRun: makeRun(),
      })
    );
    expect(html).toContain('data-testid="run-conflict-alert"');
    expect(html).not.toContain("Mark resolved");
    expect(html).toContain("Cancel run");
  });

  it("renders no conflict alert for other statuses", () => {
    const html = renderToString(
      React.createElement(RunReviewView, {
        ...baseProps,
        initialRun: makeRun({ status: "awaiting_approval", rejectionReason: null }),
      })
    );
    expect(html).not.toContain('data-testid="run-conflict-alert"');
  });

  it.each([
    ["viewer", false],
    ["contributor", false],
    ["maintainer", true],
    ["owner", true],
  ] as const)("gates Retry tests for the %s role", (userRole, visible) => {
    const html = renderToString(
      React.createElement(RunReviewView, {
        ...baseProps,
        userRole,
        initialRun: makeRun({ status: "test_failed", rejectionReason: null }),
      })
    );
    expect(html.includes("Retry tests")).toBe(visible);
  });
});
