import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { sendApprovalMagicLinkEmail, sendInviteEmail } from "@/lib/email";

const envKeys = ["NODE_ENV", "ENVIRONMENT", "VERCEL_ENV", "RESEND_API_KEY"] as const;
const originalEnv = envKeys.map((key) => [key, process.env[key]] as const);

let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;

beforeEach(() => {
  for (const key of envKeys) Reflect.deleteProperty(process.env, key);
  fetchSpy = spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected HTTP request"));
});

afterEach(() => {
  for (const [key, value] of originalEnv) {
    if (value === undefined) Reflect.deleteProperty(process.env, key);
    else Object.assign(process.env, { [key]: value });
  }
  fetchSpy.mockRestore();
});

const senders = [
  ["invite", () => sendInviteEmail("recipient@example.com", "Fixture Org", "invite-token")],
  [
    "approval",
    () =>
      sendApprovalMagicLinkEmail({
        email: "recipient@example.com",
        runId: "fixture-run",
        runTitle: "Fixture run",
        planSummary: "Fixture plan",
        estimatedCost: 1,
        approveUrl: "https://app.example.com/approve/approve-token",
        rejectUrl: "https://app.example.com/reject/reject-token",
      }),
  ],
] as const;

for (const [name, send] of senders) {
  for (const signal of ["NODE_ENV", "ENVIRONMENT", "VERCEL_ENV"] as const) {
    for (const key of [undefined, "  \t"]) {
      test(`${name} fails closed with ${signal}=production and a ${key ? "blank" : "missing"} key`, async () => {
        Object.assign(process.env, { NODE_ENV: "test", [signal]: "production" });
        if (key !== undefined) process.env.RESEND_API_KEY = key;

        expect(await send()).toEqual({ success: false, error: expect.any(String) });
        expect(fetch).not.toHaveBeenCalled();
      });
    }
  }

  for (const mode of ["test", "development"]) {
    test(`${name} works offline in ${mode} without a key`, async () => {
      Object.assign(process.env, { NODE_ENV: mode });
      expect(await send()).toEqual({ success: true, messageId: expect.stringMatching(/^mock_/) });
      expect(fetch).not.toHaveBeenCalled();
    });
  }
}

test("a configured invite send gives the provider request a deadline", async () => {
  Object.assign(process.env, { NODE_ENV: "production", RESEND_API_KEY: "  fixture-key  " });
  fetchSpy.mockResolvedValueOnce(Response.json({ id: "provider-id" }));

  expect(await sendInviteEmail("recipient@example.com", "Fixture Org", "invite-token")).toEqual({
    success: true,
    messageId: "provider-id",
  });
  expect(fetchSpy.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  expect(new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get("Authorization")).toBe(
    "Bearer fixture-key"
  );
});
