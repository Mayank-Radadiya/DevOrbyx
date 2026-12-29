import { describe, expect, it } from "bun:test";
import { getRunReviewPermissions, parseConflictFiles } from "@/components/repos/run-review-helpers";

describe("run review action visibility", () => {
  it.each(["owner", "maintainer"] as const)("lets %s decide and steer an awaiting run", (role) => {
    expect(getRunReviewPermissions(role, "awaiting_approval", "issue")).toMatchObject({
      canSubmitDecision: true,
      canSteer: true,
      canRerun: true,
    });
  });

  it("lets contributors steer an auto-rejected run with maintainer actions hidden", () => {
    expect(getRunReviewPermissions("contributor", "auto_rejected", "issue")).toMatchObject({
      canParticipate: true,
      canDecide: false,
      canSubmitDecision: false,
      canSteer: true,
      canRerun: false,
    });
  });

  it("hides decisions outside approval and rerun for runs without an issue", () => {
    expect(getRunReviewPermissions("owner", "test_failed", null)).toMatchObject({
      canSubmitDecision: false,
      canSteer: false,
      canRerun: false,
    });
    expect(getRunReviewPermissions("viewer", "awaiting_approval", "issue")).toMatchObject({
      canParticipate: false,
      canSteer: false,
    });
  });
});

describe("conflict file parsing", () => {
  it("only returns strings from the encoded file list", () => {
    expect(
      parseConflictFiles('CONFLICT_FILES::["src/lib.ts",2,null,"docs/README.md"]::merge failed')
    ).toEqual(["src/lib.ts", "docs/README.md"]);
  });

  it.each([null, "merge failed", "CONFLICT_FILES::malformed", "CONFLICT_FILES::{}"])(
    "returns an empty list for %s",
    (reason) => {
      expect(parseConflictFiles(reason)).toEqual([]);
    }
  );
});
