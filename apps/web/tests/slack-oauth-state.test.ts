import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { signSlackState, verifySlackState } from "@/lib/slack/state";

const ORG_ID = "b2222222-2222-2222-2222-222222222222";
const USER_ID = "a1111111-1111-1111-1111-111111111111";

describe("Task 164: Slack OAuth state tokens", () => {
  const originalSecret = process.env.SLACK_STATE_SECRET;

  beforeEach(() => {
    process.env.SLACK_STATE_SECRET = "slack-oauth-state-test-secret";
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.SLACK_STATE_SECRET;
    else process.env.SLACK_STATE_SECRET = originalSecret;
  });

  it("signs and verifies a state token bound to org + user", async () => {
    const state = await signSlackState({ orgId: ORG_ID, userId: USER_ID });
    expect(typeof state).toBe("string");
    const claims = await verifySlackState(state);
    expect(claims).toMatchObject({ orgId: ORG_ID, userId: USER_ID });
  });

  it("rejects a tampered state parameter before any Slack/DB call", async () => {
    const state = await signSlackState({ orgId: ORG_ID, userId: USER_ID });
    const tampered = state.slice(0, 20) + (state[20] === "a" ? "b" : "a") + state.slice(21);
    await expect(verifySlackState(tampered)).resolves.toBeNull();
  });

  it("rejects empty / malformed state", async () => {
    await expect(verifySlackState("")).resolves.toBeNull();
    await expect(verifySlackState("not-a-jwt")).resolves.toBeNull();
  });
});
