import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as postInternalNotification } from "../src/app/api/internal/notifications/route";
import { db, userPreferences } from "../src/db";

type MockDbClient = {
  select: (fields?: unknown) => unknown;
  insert: (table?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbClient;

const INTERNAL_SECRET = "test_internal_secret_for_optout_tests";
const userAId = "a1111111-1111-4111-8111-111111111111";

const prefsRowId = "f6666666-6666-4666-8666-666666666666";

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest("http://localhost:3000/api/internal/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Internal-Secret": INTERNAL_SECRET,
    },
    body: JSON.stringify(body),
  });
}

/**
 * Mocks the two select queries the internal publisher makes:
 * 1. dedup check on `notifications`
 * 2. preference lookup on `userPreferences` (resolves `prefs`)
 * plus an insert chain whose invocation is observable via the returned spy fns.
 */
function mockPublisherDb(prefs: unknown[]) {
  const insertCalls: Record<string, unknown>[] = [];
  const notifChain = {
    from: () => notifChain,
    where: () => notifChain, // dedup query always finds nothing
    limit: () => Promise.resolve([]),
  };
  const prefChain = {
    from: () => prefChain,
    where: () => prefChain,
    limit: () => Promise.resolve(prefs),
  };
  const insertChain = {
    values: (vals: Record<string, unknown>) => {
      insertCalls.push(vals);
      return insertChain;
    },
    returning: () => Promise.resolve([{ id: "e5555555-5555-4555-8555-555555555555" }]),
  };

  const dbSpy = spyOn(dbMock, "select").mockImplementation(((table?: unknown) => {
    void table;
    return {
      from: (t: unknown) => (t === userPreferences ? prefChain : notifChain),
    };
  }) as never);
  const insertSpy = spyOn(dbMock, "insert").mockReturnValue(insertChain as never);

  return {
    insertCalls,
    restore: () => {
      dbSpy.mockRestore();
      insertSpy.mockRestore();
    },
  };
}

describe("Task 83: Internal Notification Publisher Preference Enforcement", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    process.env.INTERNAL_API_SECRET = INTERNAL_SECRET;
  });

  it("returns 401 Unauthorized without a valid X-Internal-Secret header", async () => {
    const req = new NextRequest("http://localhost:3000/api/internal/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: userAId, type: "info", title: "Hello" }),
    });
    const res = await postInternalNotification(req);
    expect(res.status).toBe(401);
  });

  it("The Opt-Out Enforcement Test: issue_triage notification to opted-out user returns 200 but inserts nothing", async () => {
    process.env.INTERNAL_API_SECRET = INTERNAL_SECRET;
    const mocks = mockPublisherDb([
      {
        id: prefsRowId,
        userId: userAId,
        emailNotifications: true,
        inAppNotifications: true,
        notifyOnPrReview: true,
        notifyOnIssueTriage: false,
        theme: "system",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    activeSpies.push({ mockRestore: mocks.restore });

    const res = await postInternalNotification(
      makeRequest({
        user_id: userAId,
        type: "success",
        category: "issue_triage",
        title: "Issue triaged",
        message: "Bug report classified.",
      })
    );

    // Temporal worker treats this as success — no retry loop
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.skipped).toBe(true);

    // The database notifications table remains completely empty for this user
    expect(mocks.insertCalls).toHaveLength(0);
  });

  it("drops pr_review notifications when notify_on_pr_review is false", async () => {
    process.env.INTERNAL_API_SECRET = INTERNAL_SECRET;
    const mocks = mockPublisherDb([
      {
        id: prefsRowId,
        userId: userAId,
        emailNotifications: true,
        inAppNotifications: true,
        notifyOnPrReview: false,
        notifyOnIssueTriage: true,
        theme: "system",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    activeSpies.push({ mockRestore: mocks.restore });

    const res = await postInternalNotification(
      makeRequest({
        user_id: userAId,
        type: "success",
        category: "pr_review",
        title: "PR reviewed",
        message: "Review complete.",
      })
    );

    expect(res.status).toBe(200);
    expect(mocks.insertCalls).toHaveLength(0);
  });

  it("delivers categorized notifications when no preference row exists (safe defaults)", async () => {
    process.env.INTERNAL_API_SECRET = INTERNAL_SECRET;
    const mocks = mockPublisherDb([]); // newly signed-up user
    activeSpies.push({ mockRestore: mocks.restore });

    const res = await postInternalNotification(
      makeRequest({
        user_id: userAId,
        type: "success",
        category: "pr_review",
        title: "PR reviewed",
        message: "Review complete.",
      })
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.skipped).toBeUndefined();
    expect(data.notification_id).toBeDefined();
    expect(mocks.insertCalls).toHaveLength(1);
    expect(mocks.insertCalls[0].userId).toBe(userAId);
  });

  it("skips non-critical inserts when in_app_notifications is false, but still delivers critical errors", async () => {
    process.env.INTERNAL_API_SECRET = INTERNAL_SECRET;
    const mocks = mockPublisherDb([
      {
        id: prefsRowId,
        userId: userAId,
        emailNotifications: true,
        inAppNotifications: false,
        notifyOnPrReview: true,
        notifyOnIssueTriage: true,
        theme: "system",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    activeSpies.push({ mockRestore: mocks.restore });

    // Non-critical info notification: dropped
    const infoRes = await postInternalNotification(
      makeRequest({
        user_id: userAId,
        type: "info",
        title: "FYI only",
        message: "Nothing important happened.",
      })
    );
    expect(infoRes.status).toBe(200);
    expect(mocks.insertCalls).toHaveLength(0);

    // Critical error-severity notification still delivered
    const errorRes = await postInternalNotification(
      makeRequest({
        user_id: userAId,
        type: "error",
        title: "Run failed",
        message: "Agent run crashed.",
      })
    );
    expect(errorRes.status).toBe(200);
    expect(mocks.insertCalls).toHaveLength(1);
    expect((mocks.insertCalls[0] as { title: string }).title).toBe("Run failed");
  });
});
