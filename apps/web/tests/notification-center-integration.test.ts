import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { notifyGuardrailViolation, notifyRemediationComplete } from "../src/lib/notifications";
import { db } from "../src/db";

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  where: (condition?: unknown) => MockDbChain;
  orderBy: (order?: unknown) => MockDbChain;
  limit: (n: number) => Promise<unknown[]> & MockDbChain;
  offset: (n: number) => Promise<unknown[]>;
  values: (vals?: unknown) => MockDbChain;
  returning: () => Promise<unknown[]>;
  set: (vals?: unknown) => MockDbChain;
};

type MockDbClient = {
  select: (fields?: unknown) => unknown;
  insert: (table?: unknown) => unknown;
  update: (table?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbClient;

const userOwnerId = "a1111111-1111-4111-8111-111111111111";
const userMaintainerId = "b2222222-2222-4222-8222-222222222222";
const orgId = "c3333333-3333-4333-8333-333333333333";
const repoId = "d4444444-4444-4444-8444-444444444444";

describe("Task 125: In-App Notification Center Triggers & Integration Suite", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("notifyGuardrailViolation Trigger", () => {
    it("notifies all org owners and maintainers on critical violation", async () => {
      // 1. Mock org_memberships query returning owner + maintainer
      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        const chain = {
          from: () => chain,
          where: () => {
            if (selectCount === 1) {
              // Membership query
              return Promise.resolve([{ userId: userOwnerId }, { userId: userMaintainerId }]);
            }
            // Duplicate throttle check
            const subChain = {
              limit: () => Promise.resolve([]),
            };
            return subChain;
          },
          orderBy: () => chain,
          limit: () => Promise.resolve([]),
          offset: async () => [],
          values: () => chain,
          returning: async () => [],
          set: () => chain,
        } as unknown as MockDbChain;
        return chain;
      });
      activeSpies.push(selectSpy);

      const insertedRows: unknown[] = [];
      const insertSpy = spyOn(dbMock, "insert").mockImplementation(() => {
        const chain = {
          values: (val: unknown) => {
            insertedRows.push(val);
            return Promise.resolve([val]);
          },
        } as unknown as MockDbChain;
        return chain;
      });
      activeSpies.push(insertSpy);

      const result = await notifyGuardrailViolation({
        orgId,
        repoId,
        repoName: "acme/web",
        pullRequestNumber: 42,
        count: 1,
        violationMessage: "Hardcoded secret detected",
        filePath: "src/auth.ts",
      });

      expect(result.count).toBe(2);
      expect(result.notifiedUsers).toContain(userOwnerId);
      expect(result.notifiedUsers).toContain(userMaintainerId);
      expect(insertedRows.length).toBe(2);
    });

    it("Spam Prevention (Debouncing): debounces repeated notifications for same PR push", async () => {
      const testOrgId = "e1111111-1111-4111-8111-111111111111";
      const testRepoId = "e2222222-2222-4222-8222-222222222222";
      const prNumber = 999;

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        const chain = {
          from: () => chain,
          where: () => {
            if (selectCount === 1) {
              return Promise.resolve([{ userId: userOwnerId }]);
            }
            return { limit: () => Promise.resolve([]) };
          },
          orderBy: () => chain,
          limit: () => Promise.resolve([]),
          offset: async () => [],
          values: () => chain,
          returning: async () => [],
          set: () => chain,
        } as unknown as MockDbChain;
        return chain;
      });
      activeSpies.push(selectSpy);

      const insertSpy = spyOn(dbMock, "insert").mockImplementation(() => {
        const chain = {
          values: (val: unknown) => Promise.resolve([val]),
        } as unknown as MockDbChain;
        return chain;
      });
      activeSpies.push(insertSpy);

      // First call -> delivered
      const res1 = await notifyGuardrailViolation({
        orgId: testOrgId,
        repoId: testRepoId,
        repoName: "acme/core",
        pullRequestNumber: prNumber,
        count: 50,
      });
      expect(res1.count).toBe(1);

      // Second immediate call -> debounced
      const res2 = await notifyGuardrailViolation({
        orgId: testOrgId,
        repoId: testRepoId,
        repoName: "acme/core",
        pullRequestNumber: prNumber,
        count: 50,
      });
      expect(res2.debounced).toBe(true);
      expect(res2.count).toBe(0);
    });
  });

  describe("notifyRemediationComplete Trigger", () => {
    it("inserts remediation_complete notification with PR link actionUrl", async () => {
      const mockCreated = {
        id: "notif-rem-1",
        userId: userOwnerId,
        orgId,
        type: "remediation_complete",
        title: "Auto-Remediation Fix Committed",
        message: "Auto-fix PR #88 was opened for src/security.ts.",
        actionUrl: "https://github.com/acme/repo/pull/88",
        isRead: false,
        createdAt: new Date(),
      };

      const insertSpy = spyOn(dbMock, "insert").mockImplementation(() => {
        const chain = {
          values: () => ({
            returning: async () => [mockCreated],
          }),
        } as unknown as MockDbChain;
        return chain;
      });
      activeSpies.push(insertSpy);

      const result = await notifyRemediationComplete({
        userId: userOwnerId,
        orgId,
        repoName: "acme/repo",
        pullRequestNumber: 88,
        prUrl: "https://github.com/acme/repo/pull/88",
        filePath: "src/security.ts",
      });

      expect(result).toBeDefined();
      expect(result?.type).toBe("remediation_complete");
      expect(result?.actionUrl).toBe("https://github.com/acme/repo/pull/88");
      expect(result?.userId).toBe(userOwnerId);
    });
  });
});
