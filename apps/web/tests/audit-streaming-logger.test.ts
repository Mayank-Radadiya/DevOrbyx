import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { db, readDb } from "../src/db";
import { logAuditAction } from "../src/lib/audit-logger";
import * as temporalModule from "../src/lib/temporal";

const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testUserId = "a1111111-1111-1111-1111-111111111111";

const dbMock = db as unknown as {
  insert: (table?: unknown) => unknown;
  select: (...args: unknown[]) => unknown;
};
const readDbMock = readDb as unknown as {
  select: (...args: unknown[]) => unknown;
};

describe("Task 118: Audit Log Streaming Trigger in logAuditAction", () => {
  let insertSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn> | null = null;
  let temporalSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    insertSpy = spyOn(dbMock, "insert").mockReturnValue({
      values: () => ({
        returning: async () => [{ id: "audit_entry_stream_123" }],
      }),
    } as never);

    temporalSpy = spyOn(temporalModule, "startAuditStreamingWorkflow").mockResolvedValue({
      workflowId: "test-stream-wid",
    } as never);
  });

  afterEach(() => {
    insertSpy.mockRestore();
    selectSpy?.mockRestore();
    temporalSpy.mockRestore();
    selectSpy = null;
  });

  it("triggers startAuditStreamingWorkflow for each active destination when audit log is created", async () => {
    const activeDestinations = [
      { id: "dest-uuid-1", isActive: true },
      { id: "dest-uuid-2", isActive: true },
    ];

    selectSpy = spyOn(readDbMock, "select").mockReturnValue({
      from: () => ({
        where: () => Promise.resolve(activeDestinations),
      }),
    } as never);

    const res = await logAuditAction({
      orgId: testOrgId,
      actorId: testUserId,
      action: "personal_access_token.created",
      targetType: "personal_access_token",
      targetId: "pat-123",
      metadata: { name: "CI Token" },
    });

    expect(res.success).toBe(true);
    expect(res.id).toBe("audit_entry_stream_123");
    expect(temporalSpy).toHaveBeenCalledTimes(2);

    const firstCallArgs = temporalSpy.mock.calls[0][0];
    expect(firstCallArgs.orgId).toBe(testOrgId);
    expect(firstCallArgs.destinationId).toBe("dest-uuid-1");
    expect(firstCallArgs.logId).toBe("audit_entry_stream_123");
    expect(firstCallArgs.action).toBe("personal_access_token.created");
  });

  it("does not trigger startAuditStreamingWorkflow when organization has zero destinations", async () => {
    selectSpy = spyOn(readDbMock, "select").mockReturnValue({
      from: () => ({
        where: () => Promise.resolve([]),
      }),
    } as never);

    const res = await logAuditAction({
      orgId: testOrgId,
      actorId: testUserId,
      action: "user.role_updated",
      targetType: "user",
      targetId: "user-456",
      metadata: { role: "maintainer" },
    });

    expect(res.success).toBe(true);
    expect(temporalSpy).not.toHaveBeenCalled();
  });

  it("fails safe when startAuditStreamingWorkflow throws an unexpected error", async () => {
    const consoleErrorSpy = spyOn(console, "error").mockImplementation(() => {});

    selectSpy = spyOn(readDbMock, "select").mockReturnValue({
      from: () => ({
        where: () => Promise.resolve([{ id: "dest-uuid-1" }]),
      }),
    } as never);

    temporalSpy.mockRejectedValueOnce(new Error("Temporal server connection timeout"));

    const res = await logAuditAction({
      orgId: testOrgId,
      actorId: testUserId,
      action: "repo.synced",
      targetType: "repo",
      targetId: "repo-789",
    });

    // The audit log must still report success without interrupting user flow
    expect(res.success).toBe(true);
    expect(res.id).toBe("audit_entry_stream_123");
    expect(consoleErrorSpy).toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });
});
