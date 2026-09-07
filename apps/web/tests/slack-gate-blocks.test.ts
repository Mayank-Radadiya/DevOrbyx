import { describe, expect, it } from "bun:test";
import {
  buildGateAApprovalBlocks,
  buildGateBApprovalBlocks,
  SLACK_TEXT_LIMIT,
} from "@/lib/slack/blocks";

const RUN_ID = "c3333333-3333-3333-3333-333333333333";
const ORG_ID = "b2222222-2222-2222-2222-222222222222";

describe("Task 165: Slack Block Kit builders", () => {
  it("truncates a massive plan summary to Slack text limits", () => {
    const blocks = buildGateAApprovalBlocks({
      runId: RUN_ID,
      orgId: ORG_ID,
      title: "Fix billing",
      planSummary: "x".repeat(10_000),
      estimatedFiles: 3,
      estimatedLines: 120,
    });
    const section = blocks[1] as { text: { text: string } };
    expect(section.text.text.length).toBeLessThanOrEqual(SLACK_TEXT_LIMIT + 200);
    expect(section.text.text).toContain("…");
  });

  it("encodes run_id + org_id in approve/reject button values", () => {
    const blocks = buildGateAApprovalBlocks({
      runId: RUN_ID,
      orgId: ORG_ID,
      title: "Fix billing",
      planSummary: "short plan",
    });
    const actions = blocks[blocks.length - 1] as {
      type: string;
      elements: Array<{ action_id: string; value: string }>;
    };
    expect(actions.type).toBe("actions");
    const ids = actions.elements.map((e) => e.action_id);
    expect(ids).toContain("approve_gate_a");
    expect(ids).toContain("reject_run");
    for (const el of actions.elements) {
      expect(JSON.parse(el.value)).toMatchObject({ runId: RUN_ID, orgId: ORG_ID });
    }
  });

  it("builds Gate B blocks with file list + PR link", () => {
    const blocks = buildGateBApprovalBlocks({
      runId: RUN_ID,
      orgId: ORG_ID,
      title: "Fix billing",
      changedFiles: ["a.ts", "b.ts"],
      shortstat: "2 files changed",
      prUrl: "https://github.com/o/r/pull/1",
    });
    const section = blocks[1] as { text: { text: string } };
    expect(section.text.text).toContain("a.ts");
    expect(section.text.text).toContain("View PR");
    const actions = blocks[blocks.length - 1] as {
      elements: Array<{ action_id: string }>;
    };
    expect(actions.elements.map((e) => e.action_id)).toContain("approve_gate_b");
  });
});
