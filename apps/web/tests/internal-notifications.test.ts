import { describe, expect, test, beforeEach, afterEach, spyOn } from "bun:test";
import { POST } from "@/app/api/internal/notifications/route";
import { db } from "@/db";

describe("Task 77: Internal Notifications API (/api/internal/notifications)", () => {
  const originalEnv = { ...process.env };
  const VALID_SECRET = "devorbyx_dev_internal_api_secret_32chars_long!!";
  const userAId = "a1111111-1111-4111-8111-111111111111";
  const orgId = "c3333333-3333-4333-8333-333333333333";
  const notificationId = "e5555555-5555-4555-8555-555555555555";

  type MockDbChain = {
    from: (table?: unknown) => MockDbChain;
    where: (condition?: unknown) => MockDbChain;
    limit: (n: number) => Promise<unknown[]>;
    values: (vals?: unknown) => MockDbChain;
    returning: () => Promise<unknown[]>;
  };

  let activeSpies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.INTERNAL_API_SECRET = VALID_SECRET;
    activeSpies = [];
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  function createRequest(body: unknown, headers: Record<string, string> = {}): any {
    return new Request("http://localhost:3000/api/internal/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  const validPayload = {
    user_id: userAId,
    org_id: orgId,
    type: "success",
    title: "Repository indexed",
    message: "acme-corp/core-service is ready.",
    action_url: "/repos/acme-corp/core-service",
  };

  describe("Authentication & Security Controls (X-Internal-Secret)", () => {
    test("returns 401 Unauthorized when X-Internal-Secret header is missing", async () => {
      const res = await POST(createRequest(validPayload));
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Missing or invalid X-Internal-Secret");
    });

    test("returns 401 Unauthorized when X-Internal-Secret is incorrect", async () => {
      const res = await POST(
        createRequest(validPayload, { "X-Internal-Secret": "wrong_secret_key_12345" })
      );
      expect(res.status).toBe(401);
    });
  });

  describe("Payload Validation", () => {
    test("returns 400 Bad Request when JSON body is malformed", async () => {
      const res = await POST(
        createRequest("not-valid-json-{{{", { "X-Internal-Secret": VALID_SECRET })
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Malformed JSON");
    });

    test("returns 400 Bad Request when required fields are missing", async () => {
      const res = await POST(
        createRequest(
          { type: "info", title: "Missing user" },
          { "X-Internal-Secret": VALID_SECRET }
        )
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Invalid payload structure");
    });

    test("returns 400 Bad Request when type is not a valid notification severity", async () => {
      const res = await POST(
        createRequest(
          { ...validPayload, type: "invalid_type_foo" },
          { "X-Internal-Secret": VALID_SECRET }
        )
      );
      expect(res.status).toBe(400);
    });
  });

  describe("Deduplication & Insertion", () => {
    function mockDbSelect(selectResult: unknown[]) {
      const dbMock = db as unknown as {
        select: (fields?: unknown) => unknown;
        insert: (table?: unknown) => unknown;
      };
      const selectChain: MockDbChain = {
        from: () => selectChain,
        where: () => selectChain,
        limit: async () => selectResult,
        values: () => insertChain,
        returning: async () => [{ id: notificationId }],
      };
      const insertChain: MockDbChain = {
        from: () => selectChain,
        where: () => selectChain,
        limit: async () => [],
        values: () => insertChain,
        returning: async () => [{ id: notificationId }],
      };
      const spy = spyOn(dbMock, "select").mockReturnValue(selectChain);
      activeSpies.push(spy);
      return { dbMock, selectChain, insertChain };
    }

    test("skips insertion when identical notification created within last 5 minutes", async () => {
      const { dbMock, selectChain } = mockDbSelect([{ id: notificationId }]);
      let insertCalled = false;
      const insertSpy = spyOn(dbMock, "insert").mockImplementation(() => {
        insertCalled = true;
        return selectChain;
      });
      activeSpies.push(insertSpy);

      const res = await POST(createRequest(validPayload, { "X-Internal-Secret": VALID_SECRET }));

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.deduplicated).toBe(true);
      expect(data.notification_id).toBe(notificationId);
      expect(insertCalled).toBe(false);
    });

    test("successfully inserts a new notification and returns its id", async () => {
      const { dbMock, selectChain } = mockDbSelect([]);
      const valuesSpy = spyOn(selectChain, "values");
      const insertSpy = spyOn(dbMock, "insert").mockReturnValue(selectChain);
      activeSpies.push(insertSpy);

      const minimalPayload = {
        user_id: userAId,
        type: "error",
        title: "Ingestion failed",
        message: "Worker failed to ingest repository snapshot",
      };
      const res = await POST(createRequest(minimalPayload, { "X-Internal-Secret": VALID_SECRET }));

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.deduplicated).toBe(false);
      expect(data.notification_id).toBe(notificationId);
      // org_id / action_url are optional -> persisted as null; message is required
      expect(valuesSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: userAId,
          orgId: null,
          type: "error",
          title: "Ingestion failed",
          message: "Worker failed to ingest repository snapshot",
          actionUrl: null,
        })
      );
    });
  });
});
