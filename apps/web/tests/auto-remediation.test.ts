import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { db } from "../src/db";
import * as temporalModule from "../src/lib/temporal";
import {
  triggerAutoRemediation,
  type TriggerAutoRemediationInput,
} from "../src/lib/security/auto-remediation";

const baseInput: TriggerAutoRemediationInput = {
  orgId: "b1111111-1111-1111-1111-111111111111",
  repoId: "c1111111-1111-1111-1111-111111111111",
  guardrailLogId: "e1111111-1111-1111-1111-111111111111",
  severity: "critical",
  filePath: "src/auth/token.ts",
  violationMessage: "Hardcoded secret detected",
};

describe("Task 114: Auto-Remediation Trigger Suite", () => {
  let insertSpy: ReturnType<typeof spyOn>;
  let startSpy: ReturnType<typeof spyOn>;
  let returningImpl: () => Promise<Array<{ id: string }>>;
  let capturedValues: Record<string, unknown> | null;

  beforeEach(() => {
    capturedValues = null;
    returningImpl = async () => [{ id: "task_100" }];
    insertSpy = spyOn(db, "insert").mockImplementation(((table: unknown) => {
      void table;
      return {
        values: (vals: unknown) => {
          capturedValues = vals as Record<string, unknown>;
          return {
            onConflictDoNothing: () => ({
              returning: () => returningImpl(),
            }),
          };
        },
      };
    }) as never);
    startSpy = spyOn(temporalModule, "startAutoFixWorkflow").mockResolvedValue({
      workflowId: "autofix-task_100",
    } as never);
  });

  afterEach(() => {
    insertSpy.mockRestore();
    startSpy.mockRestore();
  });

  it("inserts a pending task and starts AutoFixWorkflow for critical violations", async () => {
    const result = await triggerAutoRemediation(baseInput);

    expect(result.triggered).toBe(true);
    expect(result.taskId).toBe("task_100");
    expect(capturedValues).toMatchObject({
      orgId: baseInput.orgId,
      repoId: baseInput.repoId,
      guardrailLogId: baseInput.guardrailLogId,
      status: "pending",
    });
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(startSpy.mock.calls[0][0]).toMatchObject({
      taskId: "task_100",
      guardrailLogId: baseInput.guardrailLogId,
      filePath: "src/auth/token.ts",
      violationMessage: "Hardcoded secret detected",
    });
  });

  it("treats strict violations as critical (logger normalization parity)", async () => {
    const result = await triggerAutoRemediation({ ...baseInput, severity: "STRICT" });
    expect(result.triggered).toBe(true);
    expect(startSpy).toHaveBeenCalledTimes(1);
  });

  it("ignores non-critical severities without touching the database", async () => {
    const result = await triggerAutoRemediation({ ...baseInput, severity: "warning" });

    expect(result).toEqual({ triggered: false, reason: "not_critical" });
    expect(capturedValues).toBeNull();
    expect(startSpy).not.toHaveBeenCalled();
  });

  it("is idempotent when a remediation task already exists for the violation", async () => {
    returningImpl = async () => [];

    const result = await triggerAutoRemediation(baseInput);

    expect(result).toEqual({ triggered: false, reason: "already_exists" });
    expect(startSpy).not.toHaveBeenCalled();
  });

  it("never throws when workflow dispatch fails (best-effort trigger)", async () => {
    startSpy.mockRejectedValue(new Error("temporal down"));

    const result = await triggerAutoRemediation(baseInput);

    expect(result).toEqual({ triggered: false, reason: "error" });
  });
});
