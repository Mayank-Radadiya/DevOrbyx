import { describe, expect, it } from "bun:test";
import { handleDevorbitCommentCommand, parseDevorbitCommand } from "@/lib/github/commands";

const base = {
  action: "created",
  issue: { number: 7 },
  repository: { id: 123 },
};

describe("/devorbit comment command parser", () => {
  it("parses approve and reject with double-quoted reason", () => {
    expect(parseDevorbitCommand("/devorbit approve")).toEqual({ action: "approve", reason: null });
    expect(parseDevorbitCommand('/devorbit reject --reason "needs tests"')).toEqual({
      action: "reject",
      reason: "needs tests",
    });
  });

  it("ignores prose mentions, bad verbs, and single-quoted reasons (fail closed)", () => {
    expect(parseDevorbitCommand("please /devorbit approve sometime")).toBeNull();
    expect(parseDevorbitCommand("/devorbit merge")).toBeNull();
    expect(parseDevorbitCommand("/devorbit reject --reason 'x'")).toBeNull();
    expect(parseDevorbitCommand("")).toBeNull();
  });

  it("non-created actions and command-less comments pass through unhandled", async () => {
    expect(
      await handleDevorbitCommentCommand({
        ...base,
        action: "deleted",
        comment: { body: "/devorbit approve", user: { login: "a" } },
      })
    ).toEqual({ handled: false });
    expect(
      await handleDevorbitCommentCommand({
        ...base,
        comment: { body: "lgtm", user: { login: "a" } },
      })
    ).toEqual({ handled: false });
  });
});
